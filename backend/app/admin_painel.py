"""Painel do administrador: ver o pipeline e as pesquisas de outros usuarios e dar creditos infinitos.

So entra quem esta em ADMIN_EMAILS. Alem de ver, o admin libera creditos infinitos, cria e exclui contas;
creditos e exclusoes ficam registrados com quem fez e quando.
"""
import asyncio
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException
from firebase_admin import auth as fb_auth
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import espaco, atividade, credit_system, excluir_conta, pipeline_store, robo_store
from app.credit_system import is_admin
from app.database import DBSearchHistory, get_db
from app.firebase_config import get_current_user

router = APIRouter(prefix="/api/admin")


async def exigir_admin(user: dict = Depends(get_current_user)) -> dict:
    if not is_admin(user.get("email")):
        raise HTTPException(status_code=403, detail="Área só para administradores.")
    return user


class Ilimitado(BaseModel):
    ativo: bool
    # cada modo tem a sua carteira: "agencia" = uid, "empresa" = uid~empresa
    modo: str = "agencia"


def _quando(ms) -> str:
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz=timezone.utc).isoformat() if ms else ""
    except (TypeError, ValueError, OSError):
        return ""


def _listar_contas() -> List[Dict[str, Any]]:
    contas = []
    pagina = fb_auth.list_users()
    while pagina is not None and len(contas) < 500:
        for u in pagina.users:
            meta = u.user_metadata
            contas.append({
                "uid": u.uid, "email": u.email or "", "nome": u.display_name or "",
                "criado_em": _quando(getattr(meta, "creation_timestamp", 0)),
                "ultimo_acesso": _quando(getattr(meta, "last_sign_in_timestamp", 0)),
                "admin": is_admin(u.email),
                "bloqueado": bool(getattr(u, "disabled", False)),
            })
        pagina = pagina.get_next_page()
    return contas


@router.get("/usuarios")
async def usuarios(_: dict = Depends(exigir_admin)):
    try:
        contas = _listar_contas()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Não consegui listar os usuários: {exc}")
    usos = await atividade.todas()
    for c in contas:
        c["ilimitado"] = await credit_system.e_ilimitado(c["uid"])
        c["ilimitado_empresa"] = await credit_system.e_ilimitado(espaco.do_modo(c["uid"], "empresa"))
        # vale o mais recente entre o login e o uso real do app (quem fica com a sessão aberta nunca refaz o login)
        c["ultimo_login"] = c["ultimo_acesso"]
        c["ultimo_acesso"] = max(c["ultimo_acesso"] or "", usos.get(c["uid"], ""))
    contas.sort(key=lambda c: c["ultimo_acesso"] or c["criado_em"], reverse=True)
    return contas


@router.get("/usuarios/{uid}/pipeline")
async def pipeline_do_usuario(uid: str, _: dict = Depends(exigir_admin)):
    itens = await pipeline_store.listar(uid)
    return {"itens": itens}


@router.get("/usuarios/{uid}/pesquisas")
async def pesquisas_do_usuario(uid: str, _: dict = Depends(exigir_admin), db: AsyncSession = Depends(get_db)):
    linhas = (await db.execute(
        select(DBSearchHistory).where(DBSearchHistory.owner_uid == uid)
        .order_by(DBSearchHistory.timestamp.desc()).limit(100)
    )).scalars().all()
    return [{"id": h.id, "niche": h.niche, "location": h.location, "total_leads": h.total_leads,
             "timestamp": h.timestamp, "leads_preview": h.leads_preview} for h in linhas]


@router.get("/usuarios/{uid}/creditos")
async def creditos_do_usuario(uid: str, _: dict = Depends(exigir_admin)):
    """O saldo e de onde ele veio (cadastro, compras, gastos, estornos): responde "por que essa conta tem tantos creditos?"."""
    from app.profile_store import get_profile
    saldo = await credit_system.get_user_balance(uid, None)
    perfil = await get_profile(uid)
    return {
        "creditos": saldo.get("credits", 0),
        "plano": perfil.plan or "",
        "historico": saldo.get("history") or [],
        "ilimitado": await credit_system.e_ilimitado(uid),
        "como_funciona": "Toda conta nova começa com 50 créditos. Planos e recargas pagos somam 150, 500 ou 3.000. Disparo e busca gastam; mensagem não entregue é estornada.",
    }


@router.post("/usuarios/{uid}/ilimitado")
async def definir_ilimitado(uid: str, req: Ilimitado, admin: dict = Depends(exigir_admin)):
    modo = "empresa" if req.modo == "empresa" else "agencia"
    carteira = espaco.do_modo(uid, modo)
    await credit_system.definir_ilimitado(carteira, req.ativo, por=admin.get("email") or "")
    return {"uid": uid, "modo": modo, "ilimitado": req.ativo}


class NovoUsuario(BaseModel):
    email: str
    nome: str = ""


class Exclusao(BaseModel):
    # o e-mail da conta, digitado de novo: a exclusao nao tem volta
    confirmar: str


def _link_de_senha(email: str) -> str:
    """O link em que a propria pessoa cria a senha: ninguem mais precisa saber qual e."""
    return re.sub(r"([?&]lang=)[^&]*", r"\1pt-BR", fb_auth.generate_password_reset_link(email))


def _falhou(onde: str, exc: Exception, aviso: str) -> HTTPException:
    print(f"Admin: {onde}: {type(exc).__name__}: {str(exc)[:160]}")
    return HTTPException(status_code=503, detail=aviso)


@router.post("/usuarios")
async def criar_usuario(req: NovoUsuario, _: dict = Depends(exigir_admin)):
    email, nome = req.email.strip().lower(), req.nome.strip()[:80]
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail="Digite um e-mail válido.")
    try:
        # senha aleatoria que ninguem ve: a pessoa cria a dela pelo link (ou entra com o Google)
        u = await asyncio.to_thread(fb_auth.create_user, email=email, display_name=nome or None, password=secrets.token_urlsafe(32))
    except fb_auth.EmailAlreadyExistsError:
        raise HTTPException(status_code=409, detail="Já existe uma conta com este e-mail.")
    except ValueError:
        raise HTTPException(status_code=422, detail="Digite um e-mail válido.")
    except Exception as exc:
        raise _falhou("nao criou a conta", exc, "Não consegui criar a conta agora. Tente de novo.")
    try:
        link = await asyncio.to_thread(_link_de_senha, email)
    except Exception as exc:
        print(f"Admin: conta criada, mas o link falhou: {type(exc).__name__}: {str(exc)[:160]}")
        link = ""
    return {"usuario": {"uid": u.uid, "email": email, "nome": nome, "criado_em": datetime.now(timezone.utc).isoformat(), "ultimo_acesso": "",
                        "admin": is_admin(email), "bloqueado": False, "ilimitado": False, "ilimitado_empresa": False}, "link": link}


async def _conta(uid: str):
    try:
        return await asyncio.to_thread(fb_auth.get_user, uid)
    except (fb_auth.UserNotFoundError, ValueError):
        raise HTTPException(status_code=404, detail="Esta conta não existe mais.")
    except Exception as exc:
        raise _falhou("nao leu a conta", exc, "Não consegui ler a conta agora. Tente de novo.")


@router.post("/usuarios/{uid}/link-senha")
async def novo_link_de_senha(uid: str, _: dict = Depends(exigir_admin)):
    u = await _conta(uid)
    if not u.email:
        raise HTTPException(status_code=422, detail="Esta conta não tem e-mail.")
    try:
        return {"link": await asyncio.to_thread(_link_de_senha, u.email)}
    except Exception as exc:
        raise _falhou("link de senha falhou", exc, "Não consegui gerar o link agora. Tente de novo.")


@router.post("/usuarios/{uid}/excluir")
async def excluir_usuario(uid: str, req: Exclusao, admin: dict = Depends(exigir_admin)):
    u = await _conta(uid)
    if u.uid == admin.get("uid"):
        raise HTTPException(status_code=403, detail="Você não pode excluir a sua própria conta por aqui.")
    if is_admin(u.email):
        raise HTTPException(status_code=403, detail="Esta conta é de administrador e não pode ser excluída por aqui.")
    if req.confirmar.strip().lower() != (u.email or u.uid).lower():
        raise HTTPException(status_code=422, detail="O e-mail digitado não é o desta conta.")
    try:
        # primeiro tranca a entrada; o login so some no fim, para dar para tentar de novo se algo falhar no meio
        await asyncio.to_thread(fb_auth.update_user, uid, disabled=True)
        await asyncio.to_thread(fb_auth.revoke_refresh_tokens, uid)
        r = await excluir_conta.apagar_dados(uid)
        await asyncio.to_thread(fb_auth.delete_user, uid)
    except Exception as exc:
        raise _falhou("exclusao incompleta", exc, "A exclusão não terminou. Clique em excluir de novo para concluir.")
    try:
        await robo_store._sql_put(f"conta_excluida:{uid}", "sistema", "conta_excluida", {
            "em": datetime.now(timezone.utc).isoformat(timespec="seconds"), "por": admin.get("email") or ""})
    except Exception as exc:
        print(f"Admin: nao registrou a exclusao: {type(exc).__name__}")
    return {"ok": True, **r}
