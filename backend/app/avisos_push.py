"""Aviso no celular (Web Push): chega mesmo com o LeadSage fechado.

Quem avisa é o serviço de push do próprio navegador (Google, Apple, Mozilla, Microsoft). O texto vai criptografado (RFC 8291): só o
aparelho que ativou consegue ler. A chave que identifica o LeadSage (VAPID, RFC 8292) é derivada do segredo que o servidor já tem
(WORKER_SECRET): não há nada novo para configurar.

O que avisa, e o cuidado de não virar incômodo:
  - o lead precisa de uma pessoa (o robô passou a conversa): sempre, uma vez por pedido;
  - o lead respondeu e o robô não vai responder: no máximo um aviso por conversa a cada 10 minutos;
  - o lead respondeu e o robô está conversando: só o começo da conversa (um aviso a cada 6 horas);
  - o lead abriu a prévia: uma vez por visita.
Nunca avisa: quem pediu para sair, resposta automática de outro robô, contato que só escreveu para o seu WhatsApp sem o LeadSage no meio.

Os aparelhos são da CONTA (valem para os dois modos). Um aviso que falha nunca atrapalha a conversa.
"""
import asyncio
import base64
import hashlib
import json
import os
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF, HKDFExpand
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app import espaco, robo_store
from app.config import settings
from app.firebase_config import get_current_user

TIPO = "push"
MAX_APARELHOS = 8
PRAZO_S = 5.0
VALE_POR_S = 6 * 3600          # celular desligado: o serviço de push guarda o aviso por até 6 horas
ESPERA_SEM_ROBO_S = 10 * 60
ESPERA_COM_ROBO_S = 6 * 3600

# Só os serviços de push dos navegadores: o endereço vem do aparelho e o servidor nunca pode ser usado para chamar outro lugar.
_SERVICOS = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
_ORDEM_P256 = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _de_b64(t: str) -> bytes:
    return base64.urlsafe_b64decode(t + "=" * (-len(t) % 4))


def endereco_valido(url: str) -> bool:
    try:
        u = urlsplit(url or "")
        porta = u.port
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    return (u.scheme == "https" and porta in (None, 443) and not u.username and len(url) <= 1000
            and any(host == s or (s.startswith(".") and host.endswith(s)) for s in _SERVICOS))


# ------------------------------------------------------------------ chaves e criptografia

def _ponto(chave: ec.EllipticCurvePublicKey) -> bytes:
    return chave.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def _chave_vapid() -> Optional[ec.EllipticCurvePrivateKey]:
    """A chave do LeadSage, sempre a mesma enquanto o segredo do servidor for o mesmo. None: servidor sem segredo, sem push."""
    segredo = settings.WORKER_SECRET or ""
    if len(segredo) < 16:
        return None
    bruto = HKDF(hashes.SHA256(), 48, b"leadsage", b"web-push-vapid-v1").derive(segredo.encode())
    return ec.derive_private_key(int.from_bytes(bruto, "big") % (_ORDEM_P256 - 1) + 1, ec.SECP256R1())


def chave_publica() -> str:
    k = _chave_vapid()
    return _b64(_ponto(k.public_key())) if k else ""


def _autorizacao(endpoint: str, agora: Optional[float] = None) -> str:
    k = _chave_vapid()
    u = urlsplit(endpoint)
    corpo = {"aud": f"{u.scheme}://{u.netloc}", "exp": int(agora or time.time()) + 12 * 3600, "sub": settings.APP_URL}
    partes = [_b64(json.dumps(x, separators=(",", ":")).encode()) for x in ({"typ": "JWT", "alg": "ES256"}, corpo)]
    r, s = utils.decode_dss_signature(k.sign(".".join(partes).encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={'.'.join(partes)}.{_b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={_b64(_ponto(k.public_key()))}"


def cifrar(texto: bytes, p256dh: str, auth: str, _efemera: Optional[ec.EllipticCurvePrivateKey] = None, _sal: Optional[bytes] = None) -> bytes:
    """aes128gcm (RFC 8188) com a chave do aparelho (RFC 8291). `_efemera` e `_sal` só nos testes: em uso são sempre novos."""
    do_aparelho = _de_b64(p256dh)
    publica = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), do_aparelho)
    efemera = _efemera or ec.generate_private_key(ec.SECP256R1())
    sal = _sal or os.urandom(16)
    minha = _ponto(efemera.public_key())
    ikm = HKDF(hashes.SHA256(), 32, _de_b64(auth), b"WebPush: info\x00" + do_aparelho + minha).derive(efemera.exchange(ec.ECDH(), publica))
    h = hmac.HMAC(sal, hashes.SHA256())
    h.update(ikm)
    prk = h.finalize()
    cek = HKDFExpand(hashes.SHA256(), 16, b"Content-Encoding: aes128gcm\x00").derive(prk)
    nonce = HKDFExpand(hashes.SHA256(), 12, b"Content-Encoding: nonce\x00").derive(prk)
    return sal + (4096).to_bytes(4, "big") + bytes([len(minha)]) + minha + AESGCM(cek).encrypt(nonce, texto + b"\x02", None)


# ------------------------------------------------------------------ aparelhos

def _chave(uid: str) -> str:
    return f"{TIPO}:{espaco.conta(uid)}"


async def aparelhos(uid: str) -> List[Dict[str, Any]]:
    return list((await robo_store._sql_get(_chave(uid)) or {}).get("aparelhos") or [])


async def _guardar(uid: str, lista: List[Dict[str, Any]]) -> None:
    await robo_store._sql_put(_chave(uid), espaco.conta(uid), TIPO, {"aparelhos": lista})


def _chave_do_aparelho(endpoint: str) -> str:
    return f"pushap:{hashlib.sha256(endpoint.encode()).hexdigest()[:40]}"


async def ativar(uid: str, endpoint: str, p256dh: str, auth: str) -> int:
    # o mesmo aparelho entrou com outra conta: a anterior para de avisar ali (o aviso mostra nome e mensagem do lead)
    dono = (await robo_store._sql_get(_chave_do_aparelho(endpoint)) or {}).get("uid")
    if dono and dono != espaco.conta(uid):
        await desativar(dono, endpoint)
    if dono != espaco.conta(uid):
        await robo_store._sql_put(_chave_do_aparelho(endpoint), espaco.conta(uid), "pushap", {"uid": espaco.conta(uid)})
    lista = [a for a in await aparelhos(uid) if a.get("endpoint") != endpoint]
    lista.append({"endpoint": endpoint, "p256dh": p256dh, "auth": auth, "em": robo_store.agora()})
    await _guardar(uid, lista[-MAX_APARELHOS:])
    return min(len(lista), MAX_APARELHOS)


async def desativar(uid: str, endpoint: str) -> None:
    lista = await aparelhos(uid)
    resto = [a for a in lista if a.get("endpoint") != endpoint]
    if len(resto) != len(lista):
        await _guardar(uid, resto)


# ------------------------------------------------------------------ envio

async def _entregar(cliente: httpx.AsyncClient, a: Dict[str, Any], corpo: bytes) -> int:
    """O status do serviço de push; 0 quando nem respondeu."""
    try:
        r = await cliente.post(a["endpoint"], content=cifrar(corpo, a["p256dh"], a["auth"]), headers={
            "Authorization": _autorizacao(a["endpoint"]), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
            "TTL": str(VALE_POR_S), "Urgency": "high"})
        return r.status_code
    except Exception as exc:
        print(f"Aviso no celular: não entregou: {type(exc).__name__}")
        return 0


async def enviar(uid: str, titulo: str, texto: str, url: str, marca: str, lista: Optional[List[Dict[str, Any]]] = None) -> int:
    """Manda para todos os aparelhos da conta e esquece os que não existem mais. Devolve quantos aceitaram. Nunca levanta erro."""
    try:
        lista = await aparelhos(uid) if lista is None else lista
        if not lista or not _chave_vapid():
            return 0
        corpo = json.dumps({"titulo": titulo[:90], "texto": " ".join(texto.split())[:180], "url": url, "marca": marca[:120]}, ensure_ascii=False).encode()
        async with httpx.AsyncClient(timeout=PRAZO_S, follow_redirects=False) as cliente:
            status = await asyncio.gather(*(_entregar(cliente, a, corpo) for a in lista))
        for a, s in zip(lista, status):
            if s in (404, 410):          # a pessoa desinstalou ou tirou a permissão
                await desativar(uid, a["endpoint"])
            elif s and not 200 <= s < 300:
                print(f"Aviso no celular: o serviço de push recusou ({s})")
        return sum(1 for s in status if 200 <= s < 300)
    except Exception as exc:
        print(f"Aviso no celular: falhou: {type(exc).__name__}: {str(exc)[:120]}")
        return 0


def _url(uid: str, tela: str) -> str:
    return f"/?tela={tela}&modo={espaco.modo_do_espaco(uid)}"


# ------------------------------------------------------------------ quando avisar

def escolher(conversa: Dict[str, Any], robo_ligado: bool, adiar: bool, transitorio: bool) -> Optional[Dict[str, Any]]:
    """O aviso que esta conversa merece agora (sem olhar o que já foi avisado) ou None.
    `adiar`: a mensagem só foi guardada; se o robô ainda vai responder, quem decide é a chamada seguinte."""
    if conversa.get("optout") or conversa.get("contato_robo"):
        return None
    do_lead = [m for m in conversa.get("mensagens") or [] if m.get("de") == "contato"]
    if not do_lead:
        return None
    ultima = do_lead[-1]
    nome = (conversa.get("nome") or "").strip() or str(conversa.get("contato") or "") or "Um lead"
    fala = " ".join(str(ultima.get("texto") or "").split()) or "Mandou uma mensagem."
    precisa = bool(conversa.get("precisa_humano")) and not transitorio
    if precisa:
        motivo = str(conversa.get("motivo") or "o robô passou a conversa para você")
        marca = hashlib.sha256(motivo.encode()).hexdigest()[:16]
        return {"tipo": "humano", "marca": marca, "titulo": f"{nome} precisa de você", "texto": f"{motivo[:1].upper()}{motivo[1:]}. \u201c{fala[:80]}\u201d", "espera": 0}
    parado = not robo_ligado or not conversa.get("robo_ativo", True)
    if adiar and not parado:
        return None
    respondeu = (conversa["mensagens"][-1].get("de") == "robo")
    if not respondeu and not parado and conversa.get("automatica_id"):
        ident = str(ultima.get("meta_id") or ultima.get("em") or ultima.get("texto") or "")
        if conversa["automatica_id"] == ident:
            return None                  # resposta automática de outro robô
    if (parado or not respondeu) and str(conversa.get("lead_id") or "in_").startswith("in_"):
        return None                      # escreveu direto para o seu WhatsApp e o robô não cuida: o próprio WhatsApp já avisa
    return {"tipo": "resposta", "marca": "", "titulo": f"{nome} respondeu", "texto": fala, "espera": ESPERA_COM_ROBO_S if respondeu else ESPERA_SEM_ROBO_S}


async def da_conversa(uid: str, conversa: Dict[str, Any], robo_ligado: bool, adiar: bool, transitorio: bool, agora: Optional[float] = None) -> bool:
    """Avisa sobre esta conversa, se for o caso e se ainda não avisou. Nunca levanta erro."""
    try:
        aviso = escolher(conversa, robo_ligado, adiar, transitorio)
        if not aviso:
            return False
        lista = await aparelhos(uid)
        if not lista:
            return False
        agora = agora or time.time()
        chave = f"pushconv:{uid}:{conversa.get('id', '')}"
        antes = await robo_store._sql_get(chave) or {}
        if aviso["tipo"] == "humano":
            if antes.get("humano") == aviso["marca"]:
                aviso = {**aviso, "tipo": "resposta", "espera": ESPERA_SEM_ROBO_S}      # já pediu ajuda antes: agora é só mais uma mensagem
        elif antes.get("humano"):
            antes = {**antes, "humano": ""}                                             # voltou ao normal: um novo pedido avisa de novo
        do_lead = [m for m in conversa["mensagens"] if m.get("de") == "contato"][-1]
        ident = str(do_lead.get("meta_id") or do_lead.get("em") or "")
        if aviso["tipo"] == "resposta" and (antes.get("fala") == ident or agora - float(antes.get("em") or 0) < aviso["espera"]):
            return False
        novo = {**antes, "em": agora, "fala": ident, **({"humano": aviso["marca"]} if aviso["tipo"] == "humano" else {})}
        await robo_store._sql_put(chave, uid, "pushconv", novo)      # marca antes de enviar: melhor perder um aviso do que repetir
        return await enviar(uid, aviso["titulo"], aviso["texto"], _url(uid, "conversas"), f"conversa:{conversa.get('id', '')}", lista) > 0
    except Exception as exc:
        print(f"Aviso no celular: conversa sem aviso: {type(exc).__name__}: {str(exc)[:120]}")
        return False


async def da_previa(uid: str, registro: Dict[str, Any]) -> bool:
    """O lead abriu (ou voltou a ver) a prévia do site."""
    try:
        lista = await aparelhos(uid)
        if not lista:
            return False
        from app.avisos import _da_previa
        a = _da_previa(registro)
        return bool(a) and await enviar(uid, a["titulo"], a["texto"], _url(uid, "leads"), f"previa:{registro.get('slug', '')}", lista) > 0
    except Exception as exc:
        print(f"Aviso no celular: prévia sem aviso: {type(exc).__name__}")
        return False


# ------------------------------------------------------------------ rotas

router = APIRouter(prefix="/api/avisos/celular", tags=["avisos"])


class Aparelho(BaseModel):
    endpoint: str = Field(..., max_length=1000)
    p256dh: str = Field("", max_length=120)
    auth: str = Field("", max_length=60)


@router.get("")
async def situacao(user: dict = Depends(get_current_user)):
    return {"chave": chave_publica()}


@router.post("")
async def ligar(req: Aparelho, user: dict = Depends(get_current_user)):
    if not _chave_vapid():
        raise HTTPException(status_code=503, detail="Os avisos no celular ainda não estão ligados no servidor.")
    if not endereco_valido(req.endpoint):
        raise HTTPException(status_code=422, detail="Este navegador usa um serviço de avisos que o LeadSage não conhece.")
    try:
        cifrar(b"x", req.p256dh, req.auth)
        if len(_de_b64(req.auth)) != 16:
            raise ValueError
    except Exception:
        raise HTTPException(status_code=422, detail="O navegador mandou um cadastro de aviso inválido. Tente ativar de novo.")
    return {"ok": True, "aparelhos": await ativar(user["uid"], req.endpoint, req.p256dh, req.auth)}


@router.post("/desligar")
async def desligar(req: Aparelho, user: dict = Depends(get_current_user)):
    await desativar(user["uid"], req.endpoint)
    return {"ok": True}


@router.post("/teste")
async def teste(req: Aparelho, user: dict = Depends(get_current_user)):
    """Manda um aviso de teste só para o aparelho que pediu."""
    este = [a for a in await aparelhos(user["uid"]) if a.get("endpoint") == req.endpoint]
    if not este:
        raise HTTPException(status_code=404, detail="Este aparelho não está ativado. Ative os avisos de novo.")
    if not await enviar(user["uid"], "Avisos ligados", "É assim que o LeadSage vai te chamar quando um lead responder.", "/?tela=avisos", "teste", este):
        raise HTTPException(status_code=502, detail="O serviço de avisos do navegador não aceitou o teste. Desative, ative de novo e repita.")
    return {"ok": True}
