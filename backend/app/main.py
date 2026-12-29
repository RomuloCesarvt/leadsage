import time
import re
import hashlib
import hmac
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import asyncio
from typing import List, Dict, Any, Optional

from pydantic import BaseModel, Field
from fastapi import FastAPI, HTTPException, Query, Depends, Request
from fastapi.responses import Response, JSONResponse
from starlette.background import BackgroundTask
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
import json

from app.config import settings
from app import bancos
from app import worker_lease as worker_lease_mod
from app.database import init_db, get_db, DBLead, DBSearchHistory, EH_POSTGRES, chave_do_lead, chaves_do_lead

from app.models import (
    LeadSearchRequest, LeadSearchResponse, LeadItem, LeadSocialLinks,
    PitchGenerationRequest, PitchGenerationResponse, FollowupsRequest,
    DispatchRequest, DispatchResponse,
    CreditTopUpRequest, CheckoutRequest, UserProfile,
    DemoSiteRequest, DemoSiteResponse,
    SiteCreateRequest, SiteItem, IntegrationSettings,
    DocumentCreateRequest, DocumentUpdateRequest, DocumentItem,
    SiteCopyRequest, SiteCopyResponse, DocumentAIRequest, DocumentAIResponse,
)
from app import identidade, nuvem_saude, transcricao
from app.leads_engine import LeadsEngine
from app.ai_client import AIIndisponivel
from app.ai_generator import AIGenerator
from app.ai_site import gerar_conteudo_de_site
from app.ai_docs import gerar_documento
from app.dispatcher import OutreachDispatcher, DispatchError, DISPATCH_COST
from app.credit_system import check_and_deduct_credits, conceder_teste_gratis, get_user_balance
from app.espaco import do_modo as _do_modo
from app import criativo as criativo_mod
from app import score_ar
from app import card_promocao
from app import valor_momento
from app import convites
import httpx
from app.firebase_config import get_current_user, db as firestore_db
from app import profile_store
from app.profile_store import get_profile, save_profile
from app.sites_store import (
    create_site, update_site, list_sites, get_site, delete_site, contar_sites,
    html_publico, garantir_apelido,
)
from app.credit_system import is_admin, acesso_total, BancoDeCreditosIndisponivel
from app.integrations_store import get_integrations, save_integrations, public_view
from app import qualificacao, fila_envio, telegram_canal, robo_store, robo_service, meta_canais, meta_oauth, robo_conexao, raio_x, banco_imagens, pipeline_store, robo_disparo, ai_oferta, servico_local, abordagem_mestra, conector_whatsapp, caixa_de_entrada, ai_providers, espelho_whatsapp, previa_abertura, agentes, avisos
from fastapi.responses import RedirectResponse
from urllib.parse import quote as _quote
from app.ai_robo import decidir as robo_decidir
from app.payments import (
    catalogo, criar_pedido, obter_pedido, listar_pedidos,
    confirmar_pagamento, achar_pacote, vincular_cobranca,
    tem_recurso, paises_do_plano, plano_de, PLANOS_MENSAIS, achar_plano_mensal, dono_da_assinatura,
)
from app import mercadopago
from app.database import AsyncSessionLocal
from app.documents_store import (
    create_document, update_document, list_documents, get_document, delete_document,
)

@asynccontextmanager
async def lifespan(_: FastAPI):
    # on_event("startup") esta deprecado e sera removido do FastAPI.
    await init_db()
    yield


app = FastAPI(
    title="LeadSage API",
    description="Backend Python para busca de leads com IA, enriquecimento e disparo automatizado.",
    version="1.0.0",
    lifespan=lifespan,
)

@app.middleware("http")
async def _laco_da_ia(request: Request, call_next):
    """As threads da IA usam o laço do servidor para compartilhar o orçamento dos motores gratuitos com as outras instâncias."""
    from app import ia_gate
    ia_gate.LOOP = asyncio.get_running_loop()
    return await call_next(request)


# allow_origins=["*"] com allow_credentials=True e uma combinacao invalida
# (o navegador recusa) e deixava qualquer site chamar a API. Com
# ALLOWED_ORIGINS definido, so as origens listadas passam.
_origins = settings.allowed_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins or ["*"],
    allow_credentials=bool(_origins),
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Modo"],
)

def _espaco(user: dict) -> str:
    """A chave de armazenamento do espaço de trabalho do modo ativo (agência = o uid de sempre; empresa = uid~empresa)."""
    return user.get("espaco") or user.get("uid")


async def usuario_do_espaco(request: Request, token: dict = Depends(get_current_user)) -> dict:
    """O usuário do token mais o espaço do modo que o app diz estar usando (cabeçalho X-Modo).

    `uid` continua sendo o da conta (perfil, plano, créditos); `espaco` é a chave dos dados de trabalho (leads, pipeline, conversas, robô...).
    """
    from app import espaco as espaco_mod, atividade
    modo = (request.headers.get("x-modo") or "").strip().lower()
    await atividade.registrar(token.get("uid") or "")        # último acesso de verdade (o login do Firebase não muda com a sessão aberta)
    return {**token, "modo": modo, "espaco": espaco_mod.do_modo(token.get("uid") or "", modo)}


async def exigir_recurso(user: dict, recurso: str, o_que: str) -> str:
    """Barra o acesso quando o plano do usuario nao inclui o recurso.

    Admin passa direto — voce precisa testar tudo sem comprar plano.
    Devolve o plan_id para quem precisar dele em seguida.
    """
    if acesso_total(user.get("email")):
        return "agencia"

    perfil = await get_profile(user.get("uid"))
    plan_id = perfil.plan_id or "previa"
    if not tem_recurso(plan_id, recurso):
        raise HTTPException(
            status_code=402,
            detail=(
                f"{o_que} não está disponível no plano {plano_de(plan_id)['nome']}. "
                "Faça um upgrade em Assinatura."
            ),
        )
    return plan_id


NOMES_PAIS = {"BR": "Brasil", "PT": "Portugal", "US": "Estados Unidos"}


def detectar_pais(location: str) -> str:
    """Deduz o pais do texto de localizacao vindo do seletor da tela."""
    texto = (location or "").lower()
    if "portugal" in texto:
        return "PT"
    if "united states" in texto or "estados unidos" in texto or texto.strip().endswith(", usa"):
        return "US"
    if "brazil" in texto or "brasil" in texto or not texto:
        return "BR"
    # Pais nao mapeado: trata como internacional, que exige plano pago
    return "OUTRO"


# Formato real da referencia de foto da Places API: places/<id>/photos/<id>
PLACE_PHOTO_RE = re.compile(r"places/[A-Za-z0-9_-]+/photos/[A-Za-z0-9_-]+")

@app.exception_handler(BancoDeCreditosIndisponivel)
async def _banco_fora(request: Request, exc: BancoDeCreditosIndisponivel):
    """503 em vez de liberar. O cliente sabe que e temporario e nos
    sabemos, pelo log, que o Firestore nao subiu."""
    print(f"CREDITO SEM BANCO: {request.url.path} recusado — Firestore indisponivel")
    return JSONResponse(status_code=503, content={"detail": str(exc)})


# Na Vercel so /api/* chega ate a funcao, entao a raiz e inalcancavel
# em producao. O mesmo corpo responde nos dois caminhos.
@app.get("/api/status")
def read_root():
    """Estado do servico.

    "armazenamento" existe porque o Firestore falha em silencio: uma
    credencial errada so aparecia como uma linha de log. Como o controle
    de credito agora recusa quando nao ha banco, da para ver aqui, sem
    login e sem expor segredo, se o deploy subiu inteiro.
    """
    return {
        "status": "online",
        "service": "LeadSage AI Prospecting Engine",
        "version": "1.0.0",
        "ia": [x["nome"] for x in ai_providers.ativos()] + (["gemini"] if settings.GEMINI_API_KEY else []),
        "armazenamento": "firestore" if firestore_db is not None else ("postgres" if EH_POSTGRES else ("sqlite" if settings.FIRESTORE_DESLIGADO else "indisponivel")),
        # os bancos SQL de reserva: qual esta no ar e qual esta de lado (sem expor conexao nem segredo)
        "bancos": bancos.CONJUNTO.estado(),
        "timestamp": datetime.now().isoformat()
    }

def _identidade(profile: UserProfile, user: dict) -> UserProfile:
    """Preenche o que o usuario ainda nao escreveu com o que veio do login.

    O token do Firebase ja traz nome, e-mail e foto de quem entrou. Usar
    isso e melhor do que default nenhum — e muito melhor do que o default
    antigo, que era a identidade do dono do sistema.

    O nome do plano vem sempre da tabela de precos: gravado no perfil ele
    envelhecia e passava a mentir.
    """
    profile.name = profile.name or user.get("name") or ""
    profile.email = profile.email or user.get("email") or ""
    profile.avatar = profile.avatar or user.get("picture") or ""
    if acesso_total(user.get("email")):
        profile.plan = plano_de("agencia")["nome"]
    else:
        profile.plan = plano_de(profile.plan_id or "previa")["nome"]
    profile.oculta_assinatura = (user.get("email") or "").strip().lower() in settings.sem_assinatura_emails
    profile.modos = profile_store.modos_permitidos(profile.modos, profile.modo, acesso_total(user.get("email")))
    if profile.modo and profile.modo not in profile.modos:
        profile.modo = profile.modos[0]          # modo que a conta não tem mais: volta para um que ela tem
    return profile


@app.get("/api/profile", response_model=UserProfile)
async def get_user_profile(user: dict = Depends(usuario_do_espaco)):
    uid = user.get("uid")
    try:
        await convites.aplicar(uid, user.get("email"))         # convite de teste liberado para este e-mail (uma vez)
    except Exception as exc:
        print(f"Convite não aplicado: {type(exc).__name__}: {exc}")
    profile = await get_profile(uid)
    balance = await get_user_balance(_espaco(user), user.get("email"))
    profile.credits = balance.get("credits", 0)
    return _identidade(profile, user)


@app.put("/api/profile", response_model=UserProfile)
async def update_user_profile(profile: UserProfile, user: dict = Depends(usuario_do_espaco)):
    """Salva o perfil do usuario autenticado.

    Antes esta rota nao exigia token e escrevia numa global de modulo,
    compartilhada por todos os usuarios.
    """
    uid = user.get("uid")
    try:
        await convites.aplicar(uid, user.get("email"))         # antes de escolher o modo: quem tem convite já nasce com os modos dele
    except Exception as exc:
        print(f"Convite não aplicado: {type(exc).__name__}: {exc}")
    # só o que a tela mandou: o seletor de modo envia apenas {"modo"}, e os campos que ficaram de fora não podem virar vazio
    corpo = profile.model_dump(exclude_unset=True)
    corpo.pop("modos", None)                       # nunca vem do usuário
    pedido = corpo.pop("modo", "")
    atual = await get_profile(uid)
    total = acesso_total(user.get("email"))
    primeira_vez_empresa = False
    if pedido in profile_store.MODOS:
        permitidos = profile_store.modos_permitidos(atual.modos, atual.modo, total)
        primeira_vez = not atual.modos and not atual.modo and not total      # conta nova escolhendo ao entrar
        if primeira_vez:
            await profile_store.liberar_modos(uid, [pedido])
            corpo["modo"] = pedido
            primeira_vez_empresa = pedido == "empresa"
        elif pedido in permitidos:
            corpo["modo"] = pedido                  # troca entre modos que a conta tem
        # senão: modo que ela não comprou, ignorado
    if primeira_vez_empresa:
        await conceder_teste_gratis(_do_modo(uid, "empresa"), "Teste grátis (LS Empresa)")
    saved = await save_profile(uid, corpo)
    balance = await get_user_balance(_espaco(user), user.get("email"))
    saved.credits = balance.get("credits", 0)
    return _identidade(saved, user)

@app.post("/api/search-leads", response_model=LeadSearchResponse)
async def search_leads(request: Request, req: LeadSearchRequest, user: dict = Depends(usuario_do_espaco), db: AsyncSession = Depends(get_db)):
    if not req.niche or not req.location:
        raise HTTPException(status_code=400, detail="Nicho e localização são obrigatórios.")

    requested_limit = req.limit or 10
    uid = _espaco(user)

    # Confere saldo ANTES de gastar a cota do Google, mas so debita
    # depois, pelo numero de leads realmente entregues. Antes o credito
    # era cobrado antecipadamente e se perdia se a busca falhasse.
    email = user.get("email")
    balance = await get_user_balance(uid, email)
    if balance.get("credits", 0) < requested_limit:
        raise HTTPException(
            status_code=402,
            detail=(
                f"Créditos insuficientes: esta busca custa {requested_limit} "
                f"e você tem {balance.get('credits', 0)}. "
                "Reduza a quantidade de leads ou recarregue em Assinatura."
            )
        )

    # Previa e Start buscam so no Brasil; Portugal e EUA a partir do Pro.
    if not acesso_total(email):
        perfil_busca = await get_profile(uid)
        permitidos = paises_do_plano(perfil_busca.plan_id or "previa")
        pais = detectar_pais(req.location)
        if pais not in permitidos:
            raise HTTPException(
                status_code=402,
                detail=(
                    f"Buscar em {NOMES_PAIS.get(pais, pais)} exige o plano Pro ou superior. "
                    "Seu plano atual busca apenas no Brasil."
                ),
            )

    try:
        leads = await LeadsEngine.search_leads(
            niche=req.niche,
            location=req.location,
            query=req.query or "",
            limit=requested_limit,
            api_key=settings.GOOGLE_MAPS_API_KEY,
            enrich=req.enrich if req.enrich is not None else True,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if user.get("modo") == "empresa":
        score_ar.aplicar(leads)          # modo empresa: chance de virar cliente de ar-condicionado, não lacuna digital

    search_id = f"sch_{uuid.uuid4().hex[:8]}"
    total_cost = len(leads)
    remaining_credits = await check_and_deduct_credits(uid, total_cost, email) if total_cost else balance.get("credits", 0)
    if remaining_credits is None:
        remaining_credits = 9999

    # Grava o lead inteiro, campo a campo pelo nome da coluna.
    #
    # Antes cada campo era listado a mao na construcao do DBLead, e todo
    # dado novo do Google (bairro, avaliacoes, diagnostico do site)
    # chegava na resposta da API mas nunca no banco: quem abrisse o
    # historico via o lead pela metade.
    colunas = {c.name for c in DBLead.__table__.columns}
    for lead in leads:
        dados = lead.model_dump()
        dados["socials"] = lead.socials.model_dump() if lead.socials else None
        registro = {k: v for k, v in dados.items() if k in colunas}
        registro["id"] = chave_do_lead(uid, str(registro.get("id", "")))
        registro["owner_uid"] = uid
        registro["search_id"] = search_id
        await db.merge(DBLead(**registro))

    db_history = DBSearchHistory(
        id=search_id,
        niche=req.niche,
        location=req.location,
        total_leads=len(leads),
        # ISO ordena corretamente como string; "%d/%m/%Y" nao ordenava
        timestamp=datetime.now().isoformat(timespec="seconds"),
        leads_preview=[l.name for l in leads[:3]],
        owner_uid=uid,
    )
    db.add(db_history)
    
    await db.commit()

    return LeadSearchResponse(
        search_id=search_id,
        niche=req.niche,
        location=req.location,
        total_found=len(leads),
        credits_consumed=total_cost,
        remaining_credits=remaining_credits,
        leads=leads,
        timestamp=datetime.now().isoformat()
    )

@app.post("/api/generate-pitch", response_model=PitchGenerationResponse)
async def generate_pitch(request: Request, req: PitchGenerationRequest, user: dict = Depends(usuario_do_espaco)):
    """Escreve a abordagem e a cadencia de aquecimento.

    Uma falha da IA agora e 503, nao 200. Antes a excecao virava o corpo
    da mensagem: o usuario recebia "Houve um erro ao processar com a IA:
    404" dentro do campo de texto, com o botao de disparar ligado.
    """
    await exigir_recurso(user, "ia_abordagem", "A IA de abordagem")
    try:
        await _preparar_pitch(user, req)
        return await AIGenerator.generate_pitch(req, api_key=settings.GEMINI_API_KEY)
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e), headers={"Retry-After": str(getattr(e, "espera_s", 0) or 15)})


async def _previa_do_lead(uid: str, lead_id: str, sites: Optional[List[Dict[str, Any]]] = None) -> str:
    """"criada" se já existe um site feito para este lead; senão "oferecer". A mensagem nunca promete o que não existe."""
    from app.sites_store import list_sites
    try:
        lista = sites if sites is not None else await list_sites(uid)
    except Exception:
        lista = []
    return "criada" if any(s.get("lead_id") == lead_id and s.get("slug") for s in lista) else "oferecer"


async def _preparar_pitch(user: dict, req: PitchGenerationRequest) -> None:
    """O produto vem do cadastro do dono, nunca do navegador: e ele que garante que a
    mensagem so cita preco, prazo e entrega reais."""
    canal_robo = await robo_store.canal_do_usuario(_espaco(user)) or {}
    perfil = await get_profile(user.get("uid"))
    if not req.user_product:
        req.user_product = perfil.product_description or ""
    ident = identidade.da_conta(canal_robo, perfil)
    if ident["configurada"]:
        # o que a pessoa escreveu em Robô → Como ele conversa vale sempre, acima do que a tela mandar
        req.apresentacao = ident["apresentacao"]
        req.nome_de_quem_escreve = ident["nome"]
        req.sender_name = ident["empresa"] or ident["nome"] or req.sender_name
    elif not req.sender_name or req.sender_name in ("Prospecção LeadSage", "LeadSage", "Consultor LeadSage"):
        req.sender_name = perfil.company_name or perfil.name or req.sender_name
    req.service_brief = abordagem_mestra.produto(canal_robo, req.lead.model_dump(), req.user_product or "")
    if ai_oferta.sem_previa(canal_robo):
        req.previa = "nenhuma"      # serviço local (ar-condicionado): a mensagem não fala de site nem de prévia
    elif req.previa not in ("criada", "oferecer"):
        req.previa = await _previa_do_lead(user.get("uid"), req.lead.id)


@app.post("/api/generate-followups")
async def generate_followups(req: FollowupsRequest, user: dict = Depends(usuario_do_espaco)):
    """As duas mensagens de acompanhamento, pedidas a parte para a primeira aparecer mais rapido."""
    await exigir_recurso(user, "ia_abordagem", "A IA de abordagem")
    try:
        await _preparar_pitch(user, req.pitch)
        seguimentos, avisos = await AIGenerator.generate_followups(req.pitch, req.primeira, api_key=settings.GEMINI_API_KEY)
        return {"follow_ups": seguimentos, "warnings": avisos}
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e), headers={"Retry-After": str(getattr(e, "espera_s", 0) or 15)})


@app.post("/api/generate-demo-site", response_model=DemoSiteResponse)
async def generate_demo_site(request: Request, req: DemoSiteRequest, user: dict = Depends(usuario_do_espaco)):
    try:
        return await AIGenerator.generate_demo_site(req, api_key=settings.GEMINI_API_KEY)
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e), headers={"Retry-After": str(getattr(e, "espera_s", 0) or 15)})


@app.post("/api/generate-site-copy", response_model=SiteCopyResponse)
async def gerar_texto_do_site(req: SiteCopyRequest, user: dict = Depends(usuario_do_espaco)):
    """Conteudo do site + a identidade visual daquele negocio."""
    await exigir_recurso(user, "ia_abordagem", "A escrita com IA")

    perfil = await get_profile(user.get("uid"))
    alvo = req.lead.model_dump() if req.lead else {}
    # O construtor pode estar sendo usado sem lead nenhum (cliente que o
    # usuario ja tem). Nesse caso o que veio dos campos da tela e tudo.
    alvo["company"] = req.empresa or alvo.get("company") or alvo.get("name") or ""
    alvo["role"] = req.categoria or alvo.get("role") or ""
    alvo["niche"] = req.categoria or alvo.get("niche") or ""
    alvo["city"] = req.cidade or alvo.get("city") or ""
    if not alvo["company"].strip():
        raise HTTPException(status_code=400, detail="Informe o nome da empresa antes de gerar os textos.")

    from app import ai_site

    lead_id = str(alvo.get("id") or "")
    guardado = await ai_site.copia_guardada(user.get("uid"), lead_id) if lead_id else None
    if guardado:
        return guardado  # o mesmo lead de novo (Disparo refeito): o texto já escrito vale, sem gastar a IA gratuita
    try:
        copia = await gerar_conteudo_de_site(
            alvo,
            settings.GEMINI_API_KEY,
            req.servico_do_usuario or perfil.product_description or "",
            rapido=True,
        )
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e), headers={"Retry-After": str(getattr(e, "espera_s", 0) or 15)})
    if lead_id:
        await ai_site.guardar_copia(user.get("uid"), lead_id, copia)
    return copia


class LogoRequest(BaseModel):
    nome: str = Field(default="", max_length=120)
    ramo: str = Field(default="", max_length=120)
    estilo: str = Field(default="", max_length=30)
    descricao: str = Field(default="", max_length=600)


@app.post("/api/logos/ideias")
async def ideias_de_logo(req: LogoRequest, user: dict = Depends(usuario_do_espaco)):
    """Conceitos de logo (símbolo, letra e cores). O desenho é feito na tela; sem IA, ela usa os símbolos do ramo."""
    from app import logos_ia

    await exigir_recurso(user, "ia_abordagem", "O criador de logos")
    if not req.nome.strip():
        raise HTTPException(status_code=400, detail="Informe o nome do negócio.")
    try:
        return {"ideias": await asyncio.to_thread(logos_ia.criar, req.nome, req.ramo, req.estilo, req.descricao, settings.GEMINI_API_KEY)}
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e))


@app.post("/api/generate-document", response_model=DocumentAIResponse)
async def gerar_documento_com_ia(
    req: DocumentAIRequest,
    user: dict = Depends(usuario_do_espaco),
    db: AsyncSession = Depends(get_db),
):
    """Redige a proposta ou o contrato a partir do lead e do briefing.

    O documento sai no mesmo formato dos modelos de texto, entao o editor
    continua reconhecendo os [CAMPOS] e o tema visual continua montando o
    PDF com a marca do usuario.
    """
    if req.kind not in ("proposta", "contrato"):
        raise HTTPException(status_code=400, detail="Tipo de documento inválido.")
    await exigir_recurso(
        user,
        "propostas" if req.kind == "proposta" else "contratos",
        "Gerar proposta com IA" if req.kind == "proposta" else "Gerar contrato com IA",
    )

    lead = None
    if req.lead_id:
        resultado = await db.execute(
            select(DBLead).where(DBLead.id.in_(chaves_do_lead(_espaco(user), req.lead_id)), DBLead.owner_uid == _espaco(user))
        )
        encontrado = resultado.scalar_one_or_none()
        if encontrado:
            lead = {
                coluna.name: getattr(encontrado, coluna.name)
                for coluna in DBLead.__table__.columns
            }

    perfil = await get_profile(user.get("uid"))
    try:
        return await gerar_documento(
            req.kind, lead, perfil.model_dump(), req.model_dump(), settings.GEMINI_API_KEY
        )
    except AIIndisponivel as e:
        raise HTTPException(status_code=503, detail=str(e), headers={"Retry-After": str(getattr(e, "espera_s", 0) or 15)})
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/dispatch", response_model=DispatchResponse)
async def dispatch_outreach(
    req: DispatchRequest,
    user: dict = Depends(usuario_do_espaco),
    db: AsyncSession = Depends(get_db),
):
    """Dispara a mensagem e so cobra o que foi de fato entregue.

    Antes o credito era debitado sempre, inclusive quando o SMTP falhava
    ou quando o canal nem tinha envio real, e o lead era marcado como
    "Enviado" de qualquer jeito.
    """
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    uid = _espaco(user)
    email = user.get("email")
    balance = await get_user_balance(uid, email)
    current_credits = balance.get("credits", 0)
    config = await get_integrations(user.get("uid"))

    try:
        response = await OutreachDispatcher.dispatch_message(req, current_credits, config)
    except ValueError as e:
        raise HTTPException(status_code=402, detail=str(e))
    except DispatchError as e:
        raise HTTPException(status_code=422, detail=str(e))

    result = await db.execute(select(DBLead).where(DBLead.id.in_(chaves_do_lead(_espaco(user), req.lead_id)), DBLead.owner_uid == _espaco(user)))
    lead = result.scalar_one_or_none()
    if lead:
        # Um link gerado nao e uma mensagem entregue
        lead.outreach_status = "Enviado" if response.delivered else "Aguardando envio manual"
        lead.last_contacted_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        lead.last_message = req.body
        await db.commit()
    if response.delivered:
        # saiu de verdade: o card anda e o lead deixa de aparecer para nova abordagem (em qualquer aparelho)
        try:
            await pipeline_store.mover(uid, req.lead_id, "Contato Enviado", motivo="mensagem enviada por você", por="voce", sozinho=True)
        except Exception as exc:
            print(f"Disparo: não moveu o card: {type(exc).__name__}: {exc}")

    if response.credits_consumed:
        remaining = await check_and_deduct_credits(uid, response.credits_consumed, email)
        if remaining is not None:
            response.remaining_credits = remaining

    return response


@app.post("/api/integrations/test-whatsapp")
async def testar_whatsapp(user: dict = Depends(usuario_do_espaco)):
    """Confere as credenciais da Meta sem enviar mensagem para ninguem."""
    config = await get_integrations(user.get("uid"))
    token = (config.get("wa_token") or "").strip()
    phone_id = (config.get("wa_phone_id") or "").strip()
    if not (token and phone_id):
        raise HTTPException(status_code=400, detail="Informe o Token e o Phone Number ID primeiro.")

    url = f"https://graph.facebook.com/v21.0/{phone_id}"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(url, headers={"Authorization": f"Bearer {token}"})
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Nao foi possivel falar com a Meta: {e}")

    dados = resp.json() if resp.content else {}
    if resp.status_code >= 400:
        motivo = (dados.get("error") or {}).get("message", "credenciais recusadas")
        raise HTTPException(status_code=400, detail=f"Meta recusou: {motivo}")

    return {
        "status": "ok",
        "numero": dados.get("display_phone_number", ""),
        "nome": dados.get("verified_name", ""),
        "qualidade": dados.get("quality_rating", ""),
    }


@app.get("/api/integrations")
async def read_integrations(user: dict = Depends(usuario_do_espaco)):
    """Nunca devolve a senha SMTP: so `has_password`."""
    return public_view(await get_integrations(user.get("uid")))


@app.put("/api/integrations")
async def update_integrations(
    req: IntegrationSettings, user: dict = Depends(usuario_do_espaco)
):
    return await save_integrations(user.get("uid"), req.model_dump())

@app.get("/api/credits/balance")
async def get_credits_balance(user: dict = Depends(usuario_do_espaco)):
    return await get_user_balance(_espaco(user), user.get("email"))

@app.get("/api/packages")
def listar_pacotes():
    """Catalogo com os precos. O cliente manda so o id na compra."""
    return {**catalogo(), "provider": settings.PAYMENT_PROVIDER or None}


@app.post("/api/checkout")
async def iniciar_compra(req: CheckoutRequest, user: dict = Depends(usuario_do_espaco)):
    """Cria o pedido pendente. NAO concede credito.

    O credito so entra pelo webhook, depois de o provedor confirmar o
    pagamento. Enquanto nao houver provedor configurado, a rota recusa em
    vez de liberar de graca.
    """
    try:
        pedido = await criar_pedido(_espaco(user), req.package_id, settings.PAYMENT_PROVIDER)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    if settings.PAYMENT_PROVIDER != "mercadopago" or not settings.MERCADOPAGO_TOKEN:
        raise HTTPException(
            status_code=503,
            detail=(
                "Pagamento ainda não configurado. O pedido foi registrado, mas "
                "nenhum crédito é liberado até a cobrança ser confirmada."
            ),
        )

    item = achar_pacote(req.package_id)
    try:
        cobranca = await mercadopago.criar_preferencia(
            token=settings.MERCADOPAGO_TOKEN,
            order_id=pedido["id"],
            titulo=f"LeadSage — {item['nome']}",
            valor_centavos=item["amount_cents"],
            url_retorno=f"{settings.APP_URL}/",
            url_webhook=f"{settings.APP_URL}/api/webhooks/pagamento",
            email_comprador=user.get("email", ""),
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    await vincular_cobranca(pedido["id"], "mercadopago", cobranca["preference_id"])
    return {"order": pedido, "checkout_url": cobranca["checkout_url"]}


def _pagamento_ativo() -> bool:
    return settings.PAYMENT_PROVIDER == "mercadopago" and bool(settings.MERCADOPAGO_TOKEN)


async def _evento_de_assinatura(tipo: str, data_id: str) -> Dict[str, Any]:
    """Aviso do Mercado Pago sobre uma assinatura. O estado real vem da API deles; o aviso só diz "olhe a assinatura X"."""
    token = settings.MERCADOPAGO_TOKEN
    try:
        if "authorized_payment" in tipo:
            cobranca = await mercadopago.consultar_cobranca_da_assinatura(token, data_id)
            if not cobranca["aprovado"]:
                return {"status": "ignorado", "motivo": f"cobranca {cobranca['status'] or 'sem status'}"}
            assinatura = await mercadopago.consultar_assinatura(token, cobranca["assinatura_id"])
            from app.payments import registrar_cobranca_da_assinatura
            return await registrar_cobranca_da_assinatura(assinatura["order_id"], cobranca["pagamento_id"])
        assinatura = await mercadopago.consultar_assinatura(token, data_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))
    pedido = await dono_da_assinatura(assinatura["id"])
    if not pedido:
        return {"status": "ignorado", "motivo": "assinatura sem pedido"}
    if assinatura["status"] in ("authorized", "paused", "cancelled"):
        await profile_store.marcar_assinatura(pedido["owner_uid"], assinatura["status"])
    return {"status": "atualizado", "assinatura": assinatura["status"]}


class AssinaturaRequest(BaseModel):
    plano_id: str


@app.get("/api/assinatura/config")
async def assinatura_config():
    """A tela só liga os botões de assinar quando o pagamento está configurado de verdade (token do Mercado Pago na Vercel)."""
    return {"ativo": _pagamento_ativo(), "planos": [{"id": p["id"], "preco_centavos": p["amount_cents"]} for p in PLANOS_MENSAIS]}


@app.post("/api/assinaturas")
async def assinar(req: AssinaturaRequest, user: dict = Depends(usuario_do_espaco)):
    """Cria o pedido da assinatura e devolve o link em que o cliente autoriza a cobrança mensal. NÃO libera nada: a licença só entra pelo webhook."""
    plano = achar_plano_mensal(req.plano_id)
    if not plano:
        raise HTTPException(status_code=400, detail="Plano mensal desconhecido.")
    if not _pagamento_ativo():
        raise HTTPException(status_code=503, detail="A cobrança mensal ainda não está ativa. Nenhuma cobrança foi feita.")
    email = (user.get("email") or "").strip()
    if not email:
        raise HTTPException(status_code=400, detail="Sua conta não tem e-mail: o Mercado Pago exige um para a assinatura.")
    pedido = await criar_pedido(_espaco(user), plano["id"], "mercadopago")
    try:
        cobranca = await mercadopago.criar_assinatura(
            token=settings.MERCADOPAGO_TOKEN, order_id=pedido["id"], titulo=f"LeadSage — {plano['nome']} (mensal)", valor_centavos=plano["amount_cents"],
            url_retorno=f"{settings.APP_URL}/", url_webhook=f"{settings.APP_URL}/api/webhooks/pagamento", email_comprador=email,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))
    await vincular_cobranca(pedido["id"], "mercadopago", cobranca["assinatura_id"])
    return {"order": pedido, "checkout_url": cobranca["checkout_url"]}


@app.post("/api/assinaturas/cancelar")
async def cancelar_assinatura(user: dict = Depends(usuario_do_espaco)):
    """Cancela a cobrança dos próximos meses. A licença já paga continua valendo até a data de validade."""
    perfil = await get_profile(user.get("uid"))
    if not perfil.assinatura_id or perfil.assinatura_status == "cancelled":
        raise HTTPException(status_code=404, detail="Você não tem uma assinatura ativa para cancelar.")
    if not _pagamento_ativo():
        raise HTTPException(status_code=503, detail="O pagamento não está configurado.")
    try:
        await mercadopago.cancelar_assinatura(settings.MERCADOPAGO_TOKEN, perfil.assinatura_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))
    await profile_store.marcar_assinatura(user.get("uid"), "cancelled")
    return {"status": "cancelada", "licenca_ate": perfil.licenca_ate}


@app.get("/api/orders")
async def meus_pedidos(user: dict = Depends(usuario_do_espaco)):
    return await listar_pedidos(user.get("uid"))


@app.get("/api/orders/{order_id}")
async def ver_pedido(order_id: str, user: dict = Depends(usuario_do_espaco)):
    pedido = await obter_pedido(user.get("uid"), order_id)
    if not pedido:
        raise HTTPException(status_code=404, detail="Pedido nao encontrado.")
    return pedido


@app.post("/api/webhooks/pagamento")
async def webhook_pagamento(request: Request):
    """Unico caminho que concede credito.

    Nao tem `Depends(get_current_user)` de proposito: quem chama e o
    Mercado Pago, nao o usuario. A autenticacao e a assinatura.

    O corpo do aviso do MP so traz o id — ele NAO diz que esta aprovado.
    Por isso, depois de conferir a assinatura, o estado real e consultado
    na API deles. Confiar no corpo seria o mesmo buraco de antes.
    """
    if not settings.PAYMENT_WEBHOOK_SECRET or not settings.MERCADOPAGO_TOKEN:
        raise HTTPException(status_code=503, detail="Webhook nao configurado.")

    corpo = await request.body()
    try:
        evento = json.loads(corpo or b"{}")
    except Exception:
        raise HTTPException(status_code=400, detail="Corpo invalido.")

    # O MP manda o id ora na query, ora no corpo.
    data_id = str(
        request.query_params.get("data.id")
        or (evento.get("data") or {}).get("id")
        or evento.get("id")
        or ""
    )
    tipo = request.query_params.get("type") or evento.get("type") or evento.get("topic") or evento.get("action", "")
    eh_assinatura = "subscription" in str(tipo) or "preapproval" in str(tipo)
    if "payment" not in str(tipo) and not eh_assinatura:
        return {"status": "ignorado", "motivo": "evento nao e de pagamento nem de assinatura"}

    if not mercadopago.assinatura_confere(
        x_signature=request.headers.get("x-signature", ""),
        x_request_id=request.headers.get("x-request-id", ""),
        data_id=data_id,
        segredo=settings.PAYMENT_WEBHOOK_SECRET,
    ):
        raise HTTPException(status_code=401, detail="Assinatura invalida.")

    if eh_assinatura:
        return await _evento_de_assinatura(str(tipo), data_id)

    try:
        pagamento = await mercadopago.consultar_pagamento(settings.MERCADOPAGO_TOKEN, data_id)
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    if not pagamento["aprovado"]:
        return {"status": "ignorado", "motivo": f"pagamento {pagamento['status']}"}

    # cobrança mensal de uma assinatura chegando como "pagamento": o pedido é de assinatura, então renova a licença (uma vez por pagamento)
    from app.payments import registrar_cobranca_da_assinatura
    from app.database import DBOrder as _DBOrder
    async with AsyncSessionLocal() as _s:
        _p = (await _s.execute(select(_DBOrder).where(_DBOrder.id == pagamento["order_id"]))).scalar_one_or_none() if pagamento["order_id"] else None
    if _p is not None and _p.tipo == "assinatura":
        return await registrar_cobranca_da_assinatura(pagamento["order_id"], pagamento["id"])

    return await confirmar_pagamento(
        provider_ref=pagamento["id"],
        provider_event=pagamento["id"],
        order_id=pagamento["order_id"],
    )


@app.get("/api/history")
async def get_search_history(user: dict = Depends(usuario_do_espaco), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(DBSearchHistory)
        .where(DBSearchHistory.owner_uid == _espaco(user))
        .order_by(DBSearchHistory.timestamp.desc())
        .limit(50)
    )
    history = result.scalars().all()
    
    out = []
    for h in history:
        out.append({
            "id": h.id,
            "niche": h.niche,
            "location": h.location,
            "total_leads": h.total_leads,
            "timestamp": h.timestamp,
            "leads_preview": h.leads_preview
        })
    return out

@app.post("/api/sites", response_model=SiteItem)
async def publish_site(req: SiteCreateRequest, user: dict = Depends(usuario_do_espaco)):
    """Salva o site gerado, respeitando a cota do plano.

    O plano concede 10, 50 ou 200 sites, mas ate agora nada era conferido:
    dava para criar quantos quisesse. Admin passa direto, como nos
    creditos.
    """
    uid = user.get("uid")
    await exigir_recurso(user, "publicar_site", "Publicar o site")

    # Previa de lead: nada e guardado sem passar na avaliacao (site de molde, de outro ramo, sem contato ou sem dados reais)
    if req.avaliacao is not None:
        from app import qualidade_site
        lead_av = req.avaliacao.get("lead") if isinstance(req.avaliacao.get("lead"), dict) else {}
        bloqueios, _ = qualidade_site.avaliar(
            req.html, {**lead_av, "id": lead_av.get("id") or req.lead_id, "company": req.company or lead_av.get("company")},
            {"ok": True} if req.avaliacao.get("copia_ia") else None, completo=bool(lead_av),
        )
        if bloqueios:
            raise HTTPException(status_code=422, detail=f"O site não passou na avaliação: {qualidade_site.resumo(bloqueios)}")

    # Reeditar nao gasta vaga: a vaga foi cobrada quando o site nasceu.
    if req.site_id:
        try:
            atualizado = await update_site(
                uid, req.site_id, req.company, req.html,
                req.template or "", req.builder_data or "",
            )
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        if atualizado is None:
            raise HTTPException(status_code=404, detail="Site não encontrado.")
        return atualizado

    if not acesso_total(user.get("email")):
        perfil = await get_profile(uid)
        cota = perfil.sites_quota or 0
        usados = await contar_sites(uid)
        if usados >= cota:
            raise HTTPException(
                status_code=402,
                detail=(
                    f"Você já usou {usados} de {cota} sites do seu plano. "
                    "Faça um upgrade em Assinatura para criar mais."
                    if cota
                    else "Seu plano ainda não inclui sites. Escolha um plano em Assinatura."
                ),
            )

    try:
        return await create_site(
            uid, req.company, req.html, req.template or "", req.lead_id or "",
            req.builder_data or "",
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# Como o "site" do Google e traduzido no CSV. O campo websiteUri quase
# nunca e site proprio: costuma ser Instagram, Linktree ou link de
# WhatsApp, e essa diferenca e o que qualifica o lead.
SITUACAO_DO_SITE = {
    "own": "site proprio",
    "social": "so rede social",
    "aggregator": "so agregador (Linktree e afins)",
    "whatsapp": "so link de WhatsApp",
    "none": "sem site",
}


@app.get("/api/leads/export")
async def exportar_leads(user: dict = Depends(usuario_do_espaco), db: AsyncSession = Depends(get_db)):
    """Exporta os leads do usuario em CSV.

    A exportacao acontecia so no navegador, sem passar pelo backend, o
    que impedia qualquer controle de plano.
    """
    await exigir_recurso(user, "exportar_leads", "Exportar leads")

    result = await db.execute(select(DBLead).where(DBLead.owner_uid == _espaco(user)))
    leads = result.scalars().all()

    # A exportacao e o que o usuario leva para o CRM dele. Levar so o
    # telefone e a nota desperdicava tudo que a busca ja descobriu.
    colunas = [
        "Empresa", "Categoria", "Tipos", "Cidade", "Bairro", "Endereco", "CEP",
        "Latitude", "Longitude", "Telefone", "Outros telefones", "WhatsApp",
        "E-mail", "Outros e-mails", "Site", "Situacao do site", "Nota do site",
        "Problemas do site", "Plataforma do site", "Instagram", "Facebook",
        "LinkedIn", "Nota", "Avaliacoes", "Destaque de avaliacao", "Faixa de preco",
        "Horario", "Aberto agora", "Oportunidade", "Qualidade", "Falta",
        "Melhor canal", "Diagnostico", "Google Maps", "Status do contato",
    ]

    def escapar(valor) -> str:
        texto = "" if valor is None else str(valor)
        return '"' + texto.replace('"', '""') + '"'

    linhas = [",".join(colunas)]
    for l in leads:
        redes = l.socials or {}
        linhas.append(",".join(escapar(v) for v in [
            l.company, l.role, "; ".join(l.place_types or []), l.city, l.neighborhood,
            l.address, l.postal_code, l.latitude, l.longitude, l.phone,
            "; ".join(l.phones_extra or []), "sim" if l.whatsapp else "nao",
            l.email, "; ".join((l.all_emails or [])[1:]), l.website,
            SITUACAO_DO_SITE.get(l.site_status or "", ""), l.site_quality,
            "; ".join(l.site_issues or []), l.site_platform,
            redes.get("instagram", ""), redes.get("facebook", ""), redes.get("linkedin", ""),
            l.rating, l.rating_count, l.review_highlight, l.price_level,
            l.opening_hours, "sim" if l.open_now else ("nao" if l.open_now is False else ""),
            l.opportunityScore, l.quality_score,
            "; ".join(l.missingDigitalAssets or []), l.best_channel, l.diagnosis,
            l.maps_url, l.outreach_status,
        ]))

    # BOM para o Excel abrir os acentos corretamente
    conteudo = chr(65279) + chr(10).join(linhas)   # BOM: Excel abre os acentos
    return Response(
        content=conteudo,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="leads-leadsage.csv"'},
    )


@app.get("/api/plan")
async def meu_plano(user: dict = Depends(usuario_do_espaco)):
    """O que o plano do usuario libera, para a tela nao oferecer o que
    vai ser barrado depois."""
    if acesso_total(user.get("email")):
        plano = plano_de("agencia")
        return {**plano, "plan_id": "agencia", "admin": is_admin(user.get("email"))}
    perfil = await get_profile(user.get("uid"))
    plano = plano_de(perfil.plan_id or "previa")
    return {**plano, "plan_id": plano["id"], "admin": False}


@app.get("/api/previa/aberturas")
async def previa_aberturas(user: dict = Depends(usuario_do_espaco)):
    """Quais prévias já foram abertas (visitas, primeira e última abertura), a mais recente primeiro."""
    return {"aberturas": await previa_abertura.listar(_espaco(user))}


@app.get("/api/s/{slug}", include_in_schema=False)
@app.get("/s/{slug}")
async def site_publico(slug: str, request: Request):
    """Serve o site gerado para quem recebeu o link.

    Sem isto o site publicado nao existia para ninguem de fora: dava para
    baixar um .html e mandar anexo. Mas a venda depende de o dono do
    negocio abrir no celular e ver a propria loja no ar — anexo nao faz
    isso.

    Aberto de proposito, e sem sessao: nenhum dado do usuario sai daqui,
    so o HTML que ele mesmo montou para mostrar. O apelido carrega um
    sufixo aleatorio, entao o endereco nao se adivinha, e o noindex
    mantem o site fora do Google enquanto e so uma amostra de venda.
    """
    slug = slug.rstrip(".,;:!?)")          # links já enviados com o ponto final colado também abrem
    html = await html_publico(slug)
    if not html:
        raise HTTPException(status_code=404, detail="Site não encontrado.")
    # quem abriu a prévia é o sinal de interesse mais forte do robô (o robô de miniatura do WhatsApp não conta)
    abertura = await previa_abertura.registrar(slug, request.headers.get("user-agent"))
    return Response(
        # depois de entregar a página: quem abriu a prévia nunca espera o aviso do dono
        background=BackgroundTask(avisos_push.da_previa, abertura["dono_uid"], abertura) if abertura and abertura.get("nova_visita") else None,
        content=html,
        media_type="text/html; charset=utf-8",
        headers={
            "X-Robots-Tag": "noindex, nofollow",
            "Cache-Control": "private, max-age=60",   # "public" deixaria a CDN servir sem passar aqui, e a abertura não seria contada
            # O site publicado mora no MESMO dominio do app, e o HTML vem do
            # usuario: sem isto, um "site" com <script> rodaria com acesso a
            # sessao de qualquer usuario do LeadSage que abrisse o link. O
            # sandbox trata a pagina como origem isolada e bloqueia script;
            # os sites gerados sao so HTML e CSS, entao nada muda para eles.
            "Content-Security-Policy": (
                "sandbox allow-popups allow-popups-to-escape-sandbox "
                "allow-top-navigation-by-user-activation; script-src 'none'; object-src 'none'"
            ),
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/sites/quota")
async def cota_de_sites(user: dict = Depends(usuario_do_espaco)):
    """Quanto da cota ja foi usado, para a tela mostrar."""
    uid = user.get("uid")
    usados = await contar_sites(uid)
    if acesso_total(user.get("email")):
        return {"usados": usados, "cota": None, "ilimitado": True}
    perfil = await get_profile(uid)
    return {"usados": usados, "cota": perfil.sites_quota or 0, "ilimitado": False}


@app.get("/api/sites")
async def get_sites(user: dict = Depends(usuario_do_espaco)):
    """Lista os sites, dando apelido aos que nasceram antes do link publico.

    Sem esse remendo, quem ja tinha sites ficaria sem link para sempre e
    teria de refazer cada um so para conseguir mandar ao cliente.
    """
    uid = user.get("uid")
    sites = await list_sites(uid)
    return [await garantir_apelido(uid, site) for site in sites]


@app.get("/api/sites/{site_id}", response_model=SiteItem)
async def get_single_site(site_id: str, user: dict = Depends(usuario_do_espaco)):
    site = await get_site(user.get("uid"), site_id)
    if not site:
        raise HTTPException(status_code=404, detail="Site nao encontrado.")
    return site


@app.delete("/api/sites/{site_id}")
async def remove_site(site_id: str, user: dict = Depends(usuario_do_espaco)):
    if not await delete_site(user.get("uid"), site_id):
        raise HTTPException(status_code=404, detail="Site nao encontrado.")
    return {"status": "deleted", "id": site_id}


@app.post("/api/documents", response_model=DocumentItem)
async def criar_documento(req: DocumentCreateRequest, user: dict = Depends(usuario_do_espaco)):
    """Salva a versao preenchida de um modelo de proposta ou contrato."""
    recurso = "propostas" if req.kind == "proposta" else "contratos"
    await exigir_recurso(user, recurso, f"Criar {req.kind}s")
    try:
        return await create_document(
            _espaco(user), req.kind, req.title, req.content,
            req.fields, req.template_id or "", req.lead_id or "",
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/documents")
async def listar_documentos(kind: str = None, user: dict = Depends(usuario_do_espaco)):
    return await list_documents(_espaco(user), kind)


@app.get("/api/documents/{doc_id}", response_model=DocumentItem)
async def obter_documento(doc_id: str, user: dict = Depends(usuario_do_espaco)):
    doc = await get_document(_espaco(user), doc_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Documento nao encontrado.")
    return doc


@app.put("/api/documents/{doc_id}", response_model=DocumentItem)
async def atualizar_documento(
    doc_id: str, req: DocumentUpdateRequest, user: dict = Depends(usuario_do_espaco)
):
    try:
        doc = await update_document(_espaco(user), doc_id, req.title, req.content, req.fields)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not doc:
        raise HTTPException(status_code=404, detail="Documento nao encontrado.")
    return doc


@app.delete("/api/documents/{doc_id}")
async def remover_documento(doc_id: str, user: dict = Depends(usuario_do_espaco)):
    if not await delete_document(_espaco(user), doc_id):
        raise HTTPException(status_code=404, detail="Documento nao encontrado.")
    return {"status": "deleted", "id": doc_id}


# ======================================================================
# Robo de atendimento (WhatsApp, Instagram, Messenger)
# ======================================================================

class RoboConfigRequest(BaseModel):
    app_secret: Optional[str] = None
    wa_token: Optional[str] = None
    wa_phone_id: Optional[str] = None
    page_id: Optional[str] = None
    page_token: Optional[str] = None
    ig_id: Optional[str] = None
    ativo: Optional[bool] = None
    objetivo: Optional[str] = None
    instrucoes: Optional[str] = Field(default=None, max_length=3000)
    link_agenda: Optional[str] = None
    nome_assistente: Optional[str] = Field(default=None, max_length=60)
    # quem fala nas mensagens (identidade.py): o nome, o cargo e a empresa de quem usa o sistema
    meu_nome: Optional[str] = Field(default=None, max_length=60)
    meu_cargo: Optional[str] = Field(default=None, max_length=60)
    minha_empresa: Optional[str] = Field(default=None, max_length=80)
    catalogo: Optional[str] = Field(default=None, max_length=4000)
    faq: Optional[str] = Field(default=None, max_length=4000)
    desconto_maximo: Optional[int] = Field(default=None, ge=0, le=50)
    condicao_especial: Optional[str] = Field(default=None, max_length=300)
    # o servico que o robo vende; normalizado em ai_oferta antes de gravar
    oferta: Optional[Dict[str, Any]] = None
    # como o robo aborda: consultiva (padrao) ou comercial (anuncia a promocao depois da previa)
    estilo: Optional[str] = Field(default=None, max_length=20)
    promocao: Optional[Dict[str, Any]] = None
    # o momento de falar de valor e as garantias (valor_momento.py)
    valor: Optional[Dict[str, Any]] = None


class PreviaPorTelefone(BaseModel):
    telefone: str = Field(min_length=8, max_length=40)
    chat_id: str = Field(default="", max_length=60)


class RoboTextoRequest(BaseModel):
    texto: str = Field(min_length=1, max_length=2000)


class RoboAtivoRequest(BaseModel):
    ativo: bool


class RoboChatRequest(BaseModel):
    telefone: str
    nome: str = ""
    mensagens: list = []
    ativar: Optional[bool] = None


class RoboTesteRequest(BaseModel):
    """Conversa simulada: o historico vem da tela, nada e gravado."""
    mensagens: List[Dict[str, str]] = Field(default_factory=list, max_length=40)
    canal: str = "whatsapp"
    lead_id: Optional[str] = None
    # o estado da negociacao volta da tela a cada mensagem do simulador
    sdr: Optional[Dict[str, Any]] = None


@app.get("/api/robo/config")
async def robo_config(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    canal = await robo_store.canal_do_usuario(_espaco(user))
    visao = robo_store.visao_publica(canal, settings.APP_URL)
    # WhatsApp na nuvem sem sinal: confere se o Render suspendeu o serviço (cota mensal do plano grátis), para a tela dizer a verdade
    if visao.get("nuvem") and not visao.get("conector_online"):
        atende = await worker_lease_mod.endereco_de_quem_atende(_espaco(user))
        # se outro serviço tem o número agora, a nuvem está funcionando; senão, confere o endereço principal
        visao["nuvem_suspensa"] = False if atende else await nuvem_saude.suspenso()
    return visao


@app.put("/api/robo/config")
async def robo_salvar_config(req: RoboConfigRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if req.objetivo and req.objetivo not in ("agendar", "site", "qualificar", "vender"):
        raise HTTPException(status_code=400, detail="Objetivo inválido.")
    dados = req.model_dump(exclude_none=True)
    if "oferta" in dados:
        dados["oferta"] = ai_oferta.normalizar(dados["oferta"])
    if "estilo" in dados and dados["estilo"] not in ai_oferta.ESTILOS:
        raise HTTPException(status_code=400, detail="Estilo de abordagem inválido.")
    if "promocao" in dados:
        dados["promocao"] = ai_oferta.normalizar_promocao(dados["promocao"])
    if "valor" in dados:
        dados["valor"] = valor_momento.normalizar(dados["valor"])
    canal = await robo_store.salvar_canal(_espaco(user), user.get("email", ""), dados)
    if canal.get("cw_hash"):
        # o Conector guarda o canal por alguns segundos; ligar o robo tem de valer na hora
        _CACHE_CONECTOR.pop(canal["cw_hash"], None)
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.get("/api/robo/webhook/{gancho}")
async def robo_webhook_verificacao(gancho: str, request: Request):
    """O aperto de mao da Meta ao cadastrar o webhook.

    Ela manda hub.verify_token e espera de volta hub.challenge, em texto
    puro. Qualquer outra coisa — inclusive JSON — e recusada pela Meta.
    """
    canal = await robo_store.canal_por_gancho(gancho)
    q = request.query_params
    if (
        canal
        and q.get("hub.mode") == "subscribe"
        and q.get("hub.verify_token")
        and hmac_igual(q.get("hub.verify_token", ""), canal.get("verify_token", ""))
    ):
        return Response(content=q.get("hub.challenge", ""), media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verificação recusada.")


def hmac_igual(a: str, b: str) -> bool:
    import hmac as _hmac
    return bool(a) and bool(b) and _hmac.compare_digest(a, b)


@app.post("/api/robo/webhook/{gancho}")
async def robo_webhook(gancho: str, request: Request):
    """Mensagem chegando da Meta.

    Sem login, de proposito: quem chama e a Meta. O que autentica e a
    assinatura HMAC com o segredo do app daquele usuario — sem ela, a
    requisicao e descartada antes de ler qualquer coisa.

    Depois de autenticada, a resposta e sempre 200, mesmo se algo falhar
    no meio: a Meta reenvia o que nao recebeu 200, e um erro nosso viraria
    uma enxurrada de reenvios. A falha fica registrada na conversa.
    """
    canal = await robo_store.canal_por_gancho(gancho)
    corpo = await request.body()
    if not canal or not meta_canais.assinatura_confere(
        corpo, request.headers.get("x-hub-signature-256", ""), canal.get("app_secret", "")
    ):
        raise HTTPException(status_code=401, detail="Assinatura inválida.")

    try:
        dados = json.loads(corpo or b"{}")
    except ValueError:
        return {"ok": True}

    for msg in meta_canais.ler_eventos(dados, canal):
        try:
            await robo_service.processar(canal, msg)
        except Exception as exc:
            print(f"Robo: falha ao processar {msg.canal}/{msg.meta_id}: {exc}")
    return {"ok": True}


# ---------------------------------------------------------------- pipeline

class PipelineSyncRequest(BaseModel):
    leads: List[Dict[str, Any]] = Field(default_factory=list, max_length=300)


class PipelineAgenteRequest(BaseModel):
    agente: str
    lead: Optional[Dict[str, Any]] = None


class PipelineReuniaoRequest(BaseModel):
    # data e hora da reunião: "2026-11-18T12:30" (horário de Brasília) ou com fuso; vazio desmarca
    em: Optional[str] = None
    texto: str = ""


@app.put("/api/pipeline/{lead_id}/reuniao")
async def pipeline_reuniao(lead_id: str, req: PipelineReuniaoRequest, user: dict = Depends(usuario_do_espaco)):
    """Marca (ou desmarca) a reunião do lead: o card vai para "Reunião" e os avisos de 1 hora e 10 minutos antes aparecem em Avisos."""
    from app import reunioes
    await exigir_recurso(user, "pipeline", "O pipeline")
    uid = _espaco(user)
    em = None
    if req.em:
        try:
            dt = datetime.fromisoformat(req.em.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(status_code=422, detail="Data e hora inválidas.")
        dt = dt if dt.tzinfo else dt.replace(tzinfo=reunioes.BRASILIA)
        em = reunioes._iso(dt)
    item = await pipeline_store.definir_reuniao(uid, lead_id, em, req.texto.strip()[:80] or (reunioes._quando_texto(dt) if em else ""), por="voce")
    if item is None:
        raise HTTPException(status_code=404, detail="Lead não encontrado no pipeline.")
    return {"etapa": item.get("etapa"), "reuniao_em": item.get("reuniao_em")}


class PipelineMoverRequest(BaseModel):
    etapa: str
    # foto do lead, para o caso de o servidor ainda nao conhece-lo
    lead: Optional[Dict[str, Any]] = None


@app.get("/api/dashboard/segmentos")
async def dashboard_segmentos(user: dict = Depends(usuario_do_espaco)):
    """Quais segmentos respondem mais, mostram mais interesse e mais pedem o link da prévia (só leitura do que já existe)."""
    from app import desempenho
    try:
        return await desempenho.do_usuario(_espaco(user))
    except Exception as exc:
        print(f"Dashboard: falha ao calcular os segmentos: {exc}")
        return {"segmentos": [], "destaques": {"responde_mais": None, "mais_interesse": None, "mais_pedem_link": None}, "minimo_para_taxa": 3}


@app.get("/api/retrospectiva")
async def retrospectiva_do_ano(ano: Optional[int] = None, user: dict = Depends(usuario_do_espaco)):
    """A retrospectiva do ano de quem está logado (só os dados da própria conta, no modo ativo)."""
    from app import retrospectiva
    vez = retrospectiva.ano_da_vez()
    ano = ano or vez
    if not 2024 <= ano <= vez + 1:
        raise HTTPException(status_code=400, detail="Ano inválido.")
    try:
        return await retrospectiva.do_usuario(_espaco(user), user.get("uid"), ano)
    except Exception as exc:
        print(f"Retrospectiva: falha ao calcular: {type(exc).__name__}: {exc}")
        raise HTTPException(status_code=503, detail="Não consegui montar a sua retrospectiva agora. Tente de novo em instantes.")


@app.get("/api/pipeline")
async def pipeline_listar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "pipeline", "O pipeline")
    itens = await pipeline_store.listar(_espaco(user))
    try:
        abertas = {a.get("lead_id"): a for a in await previa_abertura.listar(_espaco(user))}
    except Exception:
        abertas = {}   # sem a contagem o quadro continua igual
    # a qualificação de cada lead (tag colorida): do estado da conversa, sem as mensagens
    try:
        resumos = {c.get("lead_id"): c for c in await robo_store.listar_conversas(_espaco(user)) if c.get("lead_id")}
    except Exception:
        resumos = {}
    for i in itens:
        i["historico"] = (i.get("historico") or [])[-5:]
        try:
            i["qualificacao"] = qualificacao.etiqueta(i, resumos.get(i.get("id")))
        except Exception:
            pass
        a = abertas.get(i.get("id"))
        if a:
            i["previa_abertura"] = {"visitas": a.get("visitas", 0), "ultima": a.get("ultima", "")}
    return {"etapas": list(pipeline_store.TODAS), "itens": itens, "tags": qualificacao.resumo_das_tags(itens), "agentes": [{"id": k, **{c: v[c] for c in ("rotulo", "descricao")}} for k, v in agentes.AGENTES.items()]}


@app.get("/api/pipeline/analise")
async def pipeline_analise(user: dict = Depends(usuario_do_espaco)):
    """O que está funcionando: taxa de resposta por horário, dia, forma de falar de valor e arte, com dicas de ajuste (só leitura do que já existe)."""
    await exigir_recurso(user, "pipeline", "O pipeline")
    try:
        return await qualificacao.do_usuario(_espaco(user))
    except Exception as exc:
        print(f"Pipeline: falha na análise: {exc}")
        return {"abordados": 0, "responderam": 0, "taxa_resposta": 0, "horario": [], "dia": [], "valor": [], "arte": [], "dicas": [], "minimo_para_concluir": qualificacao.MINIMO_PARA_CONCLUIR}


@app.post("/api/pipeline/sync")
async def pipeline_sincronizar(req: PipelineSyncRequest, user: dict = Depends(usuario_do_espaco)):
    """O navegador entrega os leads que ja tem: e por esta copia que o robo
    reconhece quem escreveu."""
    await exigir_recurso(user, "pipeline", "O pipeline")
    return {"novos": await pipeline_store.registrar_varios(_espaco(user), req.leads, origem="salvo")}


@app.delete("/api/pipeline/{lead_id}")
async def pipeline_remover(lead_id: str, user: dict = Depends(usuario_do_espaco)):
    """Tira um lead de Meus Leads (e do pipeline). So apaga o da propria conta."""
    await exigir_recurso(user, "pipeline", "O pipeline")
    uid = _espaco(user)
    # excluir o lead cancela o que ainda ia sair para ele (fila, rascunhos, seguimentos agendados): "aquele lead saiu" de verdade
    try:
        cancelados = await fila_envio.cancelar_do_lead(uid, lead_id)
    except Exception as exc:
        print(f"Pipeline: não cancelou as mensagens do lead excluído: {exc}")
        cancelados = 0
    await pipeline_store.apagar(uid, lead_id)
    return {"status": "removed", "id": lead_id, "mensagens_canceladas": cancelados}


@app.put("/api/pipeline/{lead_id}/etapa")
async def pipeline_mover(lead_id: str, req: PipelineMoverRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "pipeline", "O pipeline")
    uid = _espaco(user)
    if not pipeline_store.etapa_valida(req.etapa):
        raise HTTPException(status_code=400, detail="Etapa desconhecida.")
    if await pipeline_store.obter(uid, lead_id) is None:
        if not req.lead:
            raise HTTPException(status_code=404, detail="Lead não encontrado no pipeline.")
        await pipeline_store.limpar_lapide(uid, lead_id)        # a pessoa mexeu no lead: ela o quer de volta
        await pipeline_store.registrar(uid, {**req.lead, "id": lead_id})
    item = await pipeline_store.mover(uid, lead_id, req.etapa, motivo="movido por você", por="voce")
    return {"etapa": pipeline_store.etapa_valida(req.etapa), "mudou": item is not None}


@app.put("/api/pipeline/{lead_id}/agente")
async def pipeline_agente(lead_id: str, req: PipelineAgenteRequest, user: dict = Depends(usuario_do_espaco)):
    """"Gerenciar agente": quem atende este lead (o robô, com um jeito de conversar, ou você)."""
    await exigir_recurso(user, "pipeline", "O pipeline")
    uid = _espaco(user)
    if not agentes.valido(req.agente):
        raise HTTPException(status_code=400, detail="Agente desconhecido.")
    if await pipeline_store.obter(uid, lead_id) is None:
        if not req.lead:
            raise HTTPException(status_code=404, detail="Lead não encontrado no pipeline.")
        await pipeline_store.limpar_lapide(uid, lead_id)
        await pipeline_store.registrar(uid, {**req.lead, "id": lead_id})
    item = await pipeline_store.definir_agente(uid, lead_id, req.agente)
    return {"agente": (item or {}).get("agente") or agentes.PADRAO, "rotulo": agentes.rotulo(req.agente)}


# ------------------------------------------------------------- fila de envio

class FilaPrepararRequest(BaseModel):
    leads: List[Dict[str, Any]] = Field(default_factory=list, max_length=fila_envio.LOTE_MAXIMO)
    tom: str = "Consultivo"
    # a pessoa confere cada mensagem antes de qualquer envio
    revisar: bool = False
    # mandar de propósito para quem já recebeu a abordagem (por padrão o robô conduz a régua e quem já recebeu sai da lista)
    reabordar: bool = False


class FilaEditarRequest(BaseModel):
    texto: Optional[str] = Field(default=None, max_length=4000)
    assunto: Optional[str] = Field(default=None, max_length=200)


class FilaIdsRequest(BaseModel):
    ids: List[str] = Field(default_factory=list, max_length=100)
    # a pessoa confirmou enviar de novo para contatos que ja receberam mensagem
    confirmar_reenvio: bool = False


def _lead_para_pitch(lead: Dict[str, Any]) -> LeadItem:
    """O navegador manda o lead como o tem; o que faltar vira vazio, para a
    abordagem não falhar por um campo opcional."""
    base = {"avatar": "", "role": "", "niche": "", "company": "", "location": "", "city": "", "email": "",
            "phone": "", "socials": {}, "quality_score": 0, "name": ""}
    dados = {**base, **{k: v for k, v in lead.items() if v is not None}}
    dados["socials"] = dados.get("socials") if isinstance(dados.get("socials"), dict) else {}
    return LeadItem.model_validate(dados)


def _instrucao_de_retomada(retomada: Optional[Dict[str, Any]]) -> str:
    """Quem ja recebeu mensagem nao ganha de novo uma apresentacao: a nova mensagem retoma a conversa."""
    if not retomada:
        return ""
    quando = str(retomada.get("quando") or "")[:10]
    return ("ESTE CONTATO JÁ RECEBEU UMA MENSAGEM NOSSA" + (f" (em {quando})" if quando else "") + ". Não se apresente como se fosse a primeira vez "
            "e não repita a abertura: escreva uma retomada curta e leve, lembrando que a prévia do site dele(a) segue disponível, com uma pergunta de sim.")


async def _funcoes_da_fila(user: dict):
    """As três pontas que a fila usa: escrever, enviar e cobrar."""
    uid, email = _espaco(user), user.get("email")
    perfil = await get_profile(uid)
    config = await get_integrations(uid)
    canal_robo = await robo_store.canal_do_usuario(uid) or {}
    produto = ""
    if ai_oferta.ativa(canal_robo):
        produto = ((canal_robo.get("oferta") or {}).get("nome") or "").strip()
    produto = produto or perfil.product_description or ""
    ident = identidade.da_conta(canal_robo, perfil)
    remetente = (ident["empresa"] or ident["nome"]) if ident["configurada"] else (perfil.company_name or perfil.name or "Prospecção LeadSage")
    apresentacao = ident["apresentacao"] if ident["configurada"] else ""
    quem_assina = ident["nome"] if ident["configurada"] else ""

    from app.sites_store import list_sites
    try:
        sites_do_usuario = await list_sites(uid)
    except Exception:
        sites_do_usuario = []

    # a posição de cada mensagem no lote: números seguidos recebem apresentação, pergunta e jeito de abrir diferentes (abordagem_mestra.escolher)
    posicao = [0]

    async def gerar(lead: Dict[str, Any], canal: str, tom: str = "Consultivo", evitar: Optional[List[str]] = None, variacao: int = 0) -> Dict[str, Any]:
        variacao = posicao[0] + int(variacao or 0) * 3
        posicao[0] += 1
        lead = dict(lead)
        retomada = lead.pop("_retomada", None)
        momento = valor_momento.escolher(canal_robo, str(lead.get("id", "")))        # o momento de falar de valor deste lead (A/B se o dono marcou dois)
        previa = "nenhuma" if ai_oferta.sem_previa(canal_robo) else await _previa_do_lead(uid, str(lead.get("id", "")), sites_do_usuario)
        if previa == "criada":
            # prévia feita por uma versão antiga do motor de sites: refeita (mesmo link) antes de o link seguir na mensagem
            from app import previa_site
            await previa_site.atualizar_se_antigo(uid, email or "", lead)
        pitch = await AIGenerator.generate_pitch(
            PitchGenerationRequest(lead=_lead_para_pitch(lead), channel=canal, tone=tom,
                                   sender_name=remetente, apresentacao=apresentacao, nome_de_quem_escreve=quem_assina,
                                   user_product=produto, previa=previa,
                                   # o seguimento automatico (2 e 5 dias depois) sai do texto escrito agora
                                   com_seguimentos=(canal == "whatsapp"),
                                   evitar=evitar or [], variacao=variacao,
                                   custom_instructions=_instrucao_de_retomada(retomada),
                                   service_brief=abordagem_mestra.produto(canal_robo, lead, produto) + "\n\n" + valor_momento.bloco(momento, canal_robo, "abordagem")),
            api_key=settings.GEMINI_API_KEY,
        )
        url = ""
        if previa == "criada":
            slug = next((s.get("slug") for s in sites_do_usuario if s.get("lead_id") == str(lead.get("id", "")) and s.get("slug")), "")
            url = f"{settings.APP_URL}/s/{slug}" if slug else ""
        return {"subject": pitch.subject, "body": pitch.body, "hook": pitch.hook, "previa": previa, "previa_url": url, "momento": momento,
                "follow_ups": [dict(f) for f in (pitch.follow_ups or []) if isinstance(f, dict)]}

    async def enviar(lead: Dict[str, Any], assunto: str, corpo: str) -> str:
        req = DispatchRequest(lead_id=str(lead.get("id", "")), lead_name=lead.get("company") or lead.get("name") or "",
                              lead_email=lead.get("email") or "", channel="email", subject=assunto, body=corpo)
        resposta = await OutreachDispatcher.dispatch_message(req, 10**6, config)
        return resposta.status

    async def pode_enviar() -> bool:
        saldo = (await get_user_balance(uid, email)).get("credits", 0)
        return saldo >= DISPATCH_COST

    async def cobrar() -> None:
        await check_and_deduct_credits(uid, DISPATCH_COST, email)

    return gerar, enviar, pode_enviar, cobrar


@app.post("/api/robo/fila/preparar")
async def fila_preparar(req: FilaPrepararRequest, user: dict = Depends(usuario_do_espaco)):
    """O robô escreve a abordagem de cada lead e entrega no canal certo.

    E-mail sai sozinho (com limite diário); WhatsApp, Instagram e LinkedIn
    ficam na fila com o link pronto para a pessoa só enviar.
    """
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    gerar, enviar, pode_enviar, cobrar = await _funcoes_da_fila(user)
    from app import ai_client
    ai_client.PRAZO_DA_IA_S.set(24.0)   # vários textos na mesma requisição de 60 s: cada um espera no máximo 20 s por vaga na IA
    try:
        return await asyncio.wait_for(
            fila_envio.preparar_lote(_espaco(user), req.leads,
                                     lambda l, c: gerar(l, c, req.tom), enviar, pode_enviar, cobrar, revisar=req.revisar, orcamento_s=44, reabordar=req.reabordar),
            timeout=56,
        )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="O preparo demorou demais. Envie menos leads por vez.")


# ---------------------------------------------------------------- agente de chat

async def _agente_contexto(user: dict):
    """plano da conta, se tem acesso total, e as ferramentas do agente (as mesmas funções dos botões do app)."""
    from app import agente_ia
    uid = _espaco(user)
    email = user.get("email")
    total = acesso_total(email)
    plano = (await get_profile(user.get("uid"))).plan_id or "previa"

    async def buscar(nicho: str, local: str, quantidade: int):
        async with AsyncSessionLocal() as db:
            r = await search_leads(None, LeadSearchRequest(niche=nicho, location=local, limit=quantidade), user, db)
        return {"search_id": r.search_id, "credits_consumed": r.credits_consumed, "leads": [l.model_dump() for l in r.leads]}

    async def saldo() -> int:
        return int((await get_user_balance(uid, email)).get("credits", 0))

    async def leads_da_busca(search_id: str):
        if not search_id:
            return []
        async with AsyncSessionLocal() as db:
            linhas = (await db.execute(select(DBLead).where(DBLead.search_id == search_id, DBLead.owner_uid == uid))).scalars().all()
        saida = []
        for l in linhas:
            d = {c.name: getattr(l, c.name) for c in DBLead.__table__.columns}
            d["id"] = str(d["id"]).split("::", 1)[-1]
            saida.append(d)
        return saida

    async def preparar_lote(leads):
        # sempre para revisão: o agente nunca envia
        return await fila_preparar(FilaPrepararRequest(leads=leads, revisar=True), user)

    async def resumo_fila():
        return fila_envio.resumo(await fila_envio.listar(uid))

    return agente_ia, plano, total, agente_ia.Ferramentas(buscar, saldo, leads_da_busca, preparar_lote, resumo_fila)


class AgenteMensagem(BaseModel):
    texto: str = Field(max_length=600)


class AgenteConfirmar(BaseModel):
    ok: bool = True


class ConhecimentoNovo(BaseModel):
    titulo: str = Field(default="", max_length=120)
    texto: str = Field(min_length=1, max_length=40000)


@app.get("/api/conhecimento")
async def conhecimento_listar(user: dict = Depends(usuario_do_espaco)):
    """A base de conhecimento do robô deste espaço (agência e empresa têm bases separadas)."""
    from app import conhecimento
    return await conhecimento.listar(_espaco(user))


@app.post("/api/conhecimento")
async def conhecimento_adicionar(body: ConhecimentoNovo, user: dict = Depends(usuario_do_espaco)):
    from app import conhecimento
    try:
        return await conhecimento.adicionar(_espaco(user), body.titulo, body.texto)
    except conhecimento.LimiteExcedido as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/conhecimento/{doc_id}")
async def conhecimento_apagar(doc_id: str, user: dict = Depends(usuario_do_espaco)):
    from app import conhecimento
    if not re.fullmatch(r"[a-f0-9]{12}", doc_id):
        raise HTTPException(status_code=400, detail="Documento inválido.")
    return {"apagados": await conhecimento.apagar(_espaco(user), doc_id)}


@app.get("/api/agente")
async def agente_estado(user: dict = Depends(usuario_do_espaco)):
    from app import agente_ia
    plano = (await get_profile(user.get("uid"))).plan_id or "previa"
    return await agente_ia.visao(_espaco(user), plano, acesso_total(user.get("email")), user.get("uid") or "")


@app.post("/api/agente/mensagem")
async def agente_mensagem(body: AgenteMensagem, user: dict = Depends(usuario_do_espaco)):
    from app import ai_client
    mod, plano, total, f = await _agente_contexto(user)

    def llm(prompt: str):
        ai_client.PRAZO_DA_IA_S.set(24.0)
        return ai_client.gerar_json(ai_client.build_client(settings.GEMINI_API_KEY), prompt, obrigatorias=["fala"], tentativas=2, prazo=time.monotonic() + 30, rapido=True, max_tokens=700)

    r = await mod.conversar(_espaco(user), body.texto, plano, total, llm, f, user.get("uid") or "")
    if r.get("sem_cota"):
        raise HTTPException(status_code=429, detail=r["erro"])
    if r.get("erro"):
        raise HTTPException(status_code=400, detail=r["erro"])
    return r


@app.post("/api/agente/confirmar")
async def agente_confirmar(body: AgenteConfirmar, user: dict = Depends(usuario_do_espaco)):
    mod, plano, total, f = await _agente_contexto(user)
    return await mod.confirmar(_espaco(user), body.ok, plano, total, f, user.get("uid") or "")


@app.post("/api/agente/continuar")
async def agente_continuar(user: dict = Depends(usuario_do_espaco)):
    mod, plano, total, f = await _agente_contexto(user)
    return await mod.continuar(_espaco(user), plano, total, f, user.get("uid") or "")


@app.get("/api/agente/busca/{search_id}")
async def agente_busca(search_id: str, user: dict = Depends(usuario_do_espaco)):
    """Os leads que o agente trouxe, para a tela mostrar em Meus Leads."""
    _, _, _, f = await _agente_contexto(user)
    return {"leads": await f.leads_da_busca(search_id)}


@app.post("/api/agente/lidas")
async def agente_lidas(user: dict = Depends(usuario_do_espaco)):
    from app import agente_ia
    await agente_ia.marcar_lidas(_espaco(user))
    return {"ok": True}


@app.delete("/api/agente")
async def agente_limpar(user: dict = Depends(usuario_do_espaco)):
    from app import agente_ia
    await agente_ia.limpar(_espaco(user))
    return {"ok": True}


class VisitaBody(BaseModel):
    cliente: Optional[str] = None
    telefone: Optional[str] = None
    servico: Optional[str] = None
    aparelhos: Optional[str] = None
    endereco: Optional[str] = None
    data: Optional[str] = None
    hora: Optional[str] = None
    observacoes: Optional[str] = None
    conversa_id: Optional[str] = None
    status: Optional[str] = None
    retorno_meses: Optional[int] = None


@app.get("/api/servico/visitas")
async def servico_visitas(user: dict = Depends(usuario_do_espaco)):
    """Modo empresa: as visitas agendadas e feitas, e os retornos de manutenção que já podem ser oferecidos (com a mensagem pronta)."""
    uid = _espaco(user)
    visitas = await servico_local.listar(uid)
    canal_robo = await robo_store.canal_do_usuario(uid) or {}
    perfil = await get_profile(uid)
    empresa = identidade.da_conta(canal_robo, perfil)["empresa"] or perfil.company_name or ""
    retornos = [{**v, "mensagem": servico_local.mensagem_de_retorno(v, empresa)} for v in servico_local.retornos_do_dia(visitas)]
    return {"visitas": visitas, "retornos": retornos}


@app.post("/api/servico/visitas")
async def servico_visita_criar(body: VisitaBody, user: dict = Depends(usuario_do_espaco)):
    try:
        return await servico_local.salvar(_espaco(user), body.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@app.put("/api/servico/visitas/{vid}")
async def servico_visita_atualizar(vid: str, body: VisitaBody, user: dict = Depends(usuario_do_espaco)):
    try:
        return await servico_local.salvar(_espaco(user), body.model_dump(exclude_none=True), vid)
    except KeyError:
        raise HTTPException(status_code=404, detail="Visita não encontrada.")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


@app.delete("/api/servico/visitas/{vid}")
async def servico_visita_apagar(vid: str, user: dict = Depends(usuario_do_espaco)):
    await servico_local.apagar(_espaco(user), vid)
    return {"ok": True}


@app.post("/api/servico/visitas/{vid}/retorno-avisado")
async def servico_retorno_avisado(vid: str, user: dict = Depends(usuario_do_espaco)):
    """A pessoa mandou (ou dispensou) o convite de retorno: some da lista."""
    uid = _espaco(user)
    v = next((x for x in await servico_local.listar(uid) if x.get("id") == vid), None)
    if not v:
        raise HTTPException(status_code=404, detail="Visita não encontrada.")
    v["retorno_avisado"] = True
    await robo_store._sql_put(f"visita:{uid}:{vid}", uid, servico_local.TIPO, v)
    return v


@app.get("/api/sistema/sincronizar-bancos")
async def sistema_sincronizar_bancos(request: Request):
    """Copia do banco em uso para os bancos de reserva (rodada todo dia pelo cron da Vercel).

    Só aceita o segredo do cron (`CRON_SECRET`, o mesmo que a Vercel manda em `Authorization: Bearer ...`). Sem o segredo configurado, recusa:
    a rota nunca fica aberta."""
    import hmac, os
    esperado = (os.getenv("CRON_SECRET") or "").strip()
    recebido = (request.headers.get("authorization") or "").removeprefix("Bearer ").strip()
    if not esperado or not hmac.compare_digest(recebido.encode(), esperado.encode()):
        raise HTTPException(status_code=401, detail="Não autorizado.")
    from app import sincronia
    return await sincronia.sincronizar()


@app.get("/api/robo/regua")
async def robo_regua(user: dict = Depends(usuario_do_espaco)):
    """A régua de seguimentos: quem já recebeu a abordagem, em que passo está e quando sai o próximo (o robô faz sozinho)."""
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    return await fila_envio.regua(_espaco(user))


@app.get("/api/robo/fila")
async def fila_listar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    uid = _espaco(user)
    # quem já foi abordado por fora da fila (celular, Conversas) sai da fila e do "Novo Lead"; a tela usa a lista para não oferecer de novo
    rec = await fila_envio.reconciliar(uid)
    itens = await fila_envio.listar(uid)
    enviados = fila_envio.ja_enviados(itens)
    return {"itens": itens[:200], "resumo": fila_envio.resumo(itens),
            "ja_contatados": sorted(set(rec.get("ja_contatados", [])) | set(enviados["telefones"])), "leads_abordados": enviados["leads"]}


@app.post("/api/robo/fila/enviar-aguardando")
async def fila_enviar_aguardando(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    _, enviar, pode_enviar, cobrar = await _funcoes_da_fila(user)
    return await fila_envio.enviar_aguardando(_espaco(user), enviar, pode_enviar, cobrar)


@app.patch("/api/robo/fila/{item_id}")
async def fila_editar(item_id: str, req: FilaEditarRequest, user: dict = Depends(usuario_do_espaco)):
    """Corrige a mensagem ou o assunto de um item que ainda não saiu."""
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    try:
        item = await fila_envio.editar(_espaco(user), item_id, req.texto, req.assunto)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    if item is None:
        raise HTTPException(status_code=404, detail="Esse item não existe ou já saiu.")
    return item


@app.post("/api/robo/fila/aprovar")
async def fila_aprovar(req: FilaIdsRequest, user: dict = Depends(usuario_do_espaco)):
    """Libera para sair as mensagens que a pessoa revisou e deixou marcadas."""
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    _, enviar, pode_enviar, cobrar = await _funcoes_da_fila(user)
    return await fila_envio.aprovar(_espaco(user), req.ids, enviar, pode_enviar, cobrar, confirmar_reenvio=req.confirmar_reenvio)


@app.post("/api/robo/fila/descartar")
async def fila_descartar(req: FilaIdsRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    n = await fila_envio.descartar(_espaco(user), req.ids)
    return {"descartadas": n, "resumo": fila_envio.resumo(await fila_envio.listar(_espaco(user)))}


@app.post("/api/robo/whats/retomar")
async def whats_retomar(user: dict = Depends(usuario_do_espaco)):
    """Tira a pausa por falhas seguidas (o usuário conferiu que o número está normal)."""
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid)
    if not canal:
        raise HTTPException(status_code=404, detail="O WhatsApp ainda não foi conectado.")
    canal = {**canal, "uid": uid}
    conector_whatsapp.retomar(canal)
    await _gravar_canal_do_conector(canal)
    return await conector_whatsapp.estado_da_fila(canal)


@app.post("/api/robo/fila/descartar-todos")
async def fila_descartar_todos(user: dict = Depends(usuario_do_espaco)):
    """Esvazia a fila inteira de uma vez (rascunhos, pendentes, com falha); o que ja foi enviado fica."""
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    n = await fila_envio.descartar_todos(_espaco(user))
    return {"descartadas": n, "resumo": fila_envio.resumo(await fila_envio.listar(_espaco(user)))}


@app.post("/api/robo/fila/{item_id}/enviado")
async def fila_marcar_enviado(item_id: str, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    item = await fila_envio.marcar_enviado(_espaco(user), item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item não encontrado na fila.")
    return item


@app.post("/api/robo/fila/{item_id}/pular")
async def fila_pular(item_id: str, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    item = await fila_envio.pular(_espaco(user), item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item não encontrado na fila.")
    return item


# ------------------------------------------------------------------ disparo

class DisparoRequest(BaseModel):
    lead_ids: List[str] = Field(default_factory=list, max_length=robo_disparo.TAMANHO_LOTE)
    consentimento: bool = False


@app.get("/api/robo/whatsapp/modelo")
async def robo_modelo_status(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    cfg = await robo_store.canal_do_usuario(_espaco(user))
    try:
        return {**await robo_disparo.status_modelo(cfg), "texto": robo_disparo.CORPO_PADRAO,
                "lote": robo_disparo.TAMANHO_LOTE}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/robo/whatsapp/modelo")
async def robo_modelo_criar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    cfg = await robo_store.canal_do_usuario(_espaco(user))
    try:
        return await robo_disparo.criar_modelo(cfg)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/robo/disparar")
async def robo_disparar(req: DisparoRequest, user: dict = Depends(usuario_do_espaco)):
    """Primeira mensagem pelo WhatsApp do cliente, com modelo aprovado."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    await exigir_recurso(user, "ia_abordagem", "O disparo")
    uid, email = _espaco(user), user.get("email", "")
    cfg = await robo_store.canal_do_usuario(uid)
    perfil = await get_profile(uid)
    try:
        return await robo_disparo.disparar(uid, email, cfg, perfil.model_dump(), req.lead_ids, req.consentimento)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.get("/api/robo/conversas")
async def robo_conversas(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    conversas = await robo_store.listar_conversas(uid)
    try:
        itens = await fila_envio.listar(uid)
    except Exception as exc:
        print(f"Caixa de entrada: sem a fila de envio: {exc}")
        itens = []
    return caixa_de_entrada.juntar(conversas, itens)


@app.get("/api/avisos")
async def listar_avisos(user: dict = Depends(usuario_do_espaco)):
    """O que o dono precisa saber agora: prévia aberta, lead pedindo uma pessoa, resposta nova. Cada fonte que falhar só some da lista."""
    uid = _espaco(user)
    try:
        aberturas = await previa_abertura.listar(uid)
    except Exception as exc:
        print(f"Avisos: sem as prévias abertas: {type(exc).__name__}")
        aberturas = []
    try:
        conversas = await robo_store.listar_conversas(uid)
    except Exception as exc:
        print(f"Avisos: sem as conversas: {type(exc).__name__}")
        conversas = []
    try:
        marcadas = [i for i in await pipeline_store.listar(uid) if i.get("reuniao_em")]
    except Exception as exc:
        print(f"Avisos: sem as reuniões: {type(exc).__name__}")
        marcadas = []
    return {"avisos": avisos.montar(aberturas, conversas, reunioes_marcadas=marcadas)}


@app.get("/api/robo/conversas/{cid}")
async def robo_conversa(cid: str, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if cid.startswith(caixa_de_entrada.PREFIXO_ENVIO):
        item = await fila_envio.obter(_espaco(user), cid[len(caixa_de_entrada.PREFIXO_ENVIO):])
        if not item or item.get("status") not in ("enviado", "enviando"):
            raise HTTPException(status_code=404, detail="Conversa não encontrada.")
        return caixa_de_entrada.conversa_do_envio(item)
    uid = _espaco(user)
    conversa = await robo_store.obter_conversa(uid, cid)
    if not conversa:
        raise HTTPException(status_code=404, detail="Conversa não encontrada.")
    if conversa.get("canal") == "whatsapp":
        conversa = await _com_o_chat_do_whatsapp(uid, conversa)
    return conversa


async def _com_o_chat_do_whatsapp(uid: str, conversa: Dict[str, Any]) -> Dict[str, Any]:
    """A conversa inteira como no WhatsApp: o que o robô gravou junto do chat de verdade (espelho), sem repetir e sem perder falas.

    Nunca derruba a conversa: sem espelho (conector fora, nada sincronizado ainda) devolve exatamente o que o robô tem."""
    from app import thread_whatsapp
    try:
        contato = conversa.get("contato", "")
        chat_id = ""
        chats, _ = await espelho_whatsapp.ler_chats(uid)
        for c in chats:
            if pipeline_store.mesmo_telefone(str(c.get("telefone") or c.get("id", "")).split("@")[0], contato):
                chat_id = str(c["id"])
                break
        digitos = re.sub(r"\D", "", contato)
        chat_id = chat_id or (f"{digitos}@c.us" if len(digitos) >= 10 else "")
        if not espelho_whatsapp.chat_valido(chat_id):
            return conversa
        await espelho_whatsapp.marcar_olhando(uid, abrir=chat_id)       # o conector traz esta conversa inteira enquanto ela esta aberta
        mensagens, idade = await espelho_whatsapp.ler_mensagens(uid, chat_id)
        if not mensagens:
            return conversa
        return {**conversa, "mensagens": thread_whatsapp.juntar(conversa.get("mensagens") or [], mensagens), "whatsapp_idade_s": idade}
    except Exception as exc:
        print(f"Conversa: nao juntou com o chat do WhatsApp: {type(exc).__name__}: {exc}")
        return conversa


@app.post("/api/robo/conversas/{cid}/robo")
async def robo_ligar_desligar(cid: str, req: RoboAtivoRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    conversa = await robo_store.obter_conversa(uid, cid)
    if not conversa:
        raise HTTPException(status_code=404, detail="Conversa não encontrada.")
    from app.ai_robo import quis_sair
    if req.ativo and quis_sair(conversa):
        # Religar o robo para quem pediu para sair e o caminho mais curto
        # para denuncia e banimento do numero.
        raise HTTPException(
            status_code=409,
            detail="Esta pessoa pediu para não receber mais mensagens. O robô não pode ser religado.",
        )
    conversa["robo_ativo"] = req.ativo
    if req.ativo:
        conversa["precisa_humano"] = False
        conversa["motivo"] = ""
        # religar na mao vale mais do que a suspeita de robo: recomeça a contar do zero
        conversa["contato_robo"] = False
        conversa.pop("classificado", None)
        conversa["automaticas"] = 0
        conversa["falhas_ia"] = 0
        conversa.pop("silencio", None)
    conversa["atualizado"] = robo_store.agora()
    await robo_store.salvar_conversa(uid, conversa)
    return await _com_o_chat_do_whatsapp(uid, conversa)


@app.post("/api/robo/chat")
async def robo_no_chat(req: RoboChatRequest, user: dict = Depends(usuario_do_espaco)):
    """O robô em qualquer conversa do WhatsApp: liga/pausa (ativar) ou só avalia pelo contexto se o outro lado é um robô."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    try:
        c = await robo_service.avaliar_chat(_espaco(user), req.telefone, req.nome, req.mensagens, req.ativar)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return {k: v for k, v in c.items() if k != "mensagens"}


@app.post("/api/robo/conversas/{cid}/responder")
async def robo_responder(cid: str, req: RoboTextoRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if cid.startswith(caixa_de_entrada.PREFIXO_ENVIO):
        raise HTTPException(
            status_code=409,
            detail="Esta pessoa ainda não respondeu. Quando responder, a conversa se abre aqui e você pode escrever.",
        )
    try:
        return await _com_o_chat_do_whatsapp(_espaco(user), await robo_service.responder_como_humano(_espaco(user), cid, req.texto))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


class CriativoRequest(BaseModel):
    nome: str = Field(default="criativo", max_length=120)
    mime: str = Field(max_length=60)
    dados: str = Field(max_length=5_000_000)       # base64 (até ~3 MB de arquivo)
    legenda: str = Field(default="", max_length=600)
    usos: Dict[str, bool] = Field(default_factory=dict)


class CriativoOpcoes(BaseModel):
    legenda: Optional[str] = Field(default=None, max_length=600)
    usos: Optional[Dict[str, bool]] = None


@app.get("/api/robo/criativo")
async def criativo_ver(user: dict = Depends(usuario_do_espaco)):
    return criativo_mod.publico(await criativo_mod.obter(_espaco(user)))


@app.put("/api/robo/criativo")
async def criativo_salvar(req: CriativoRequest, user: dict = Depends(usuario_do_espaco)):
    try:
        return criativo_mod.publico(await criativo_mod.salvar(_espaco(user), req.nome, req.mime, req.dados, req.legenda, req.usos))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.patch("/api/robo/criativo")
async def criativo_opcoes(req: CriativoOpcoes, user: dict = Depends(usuario_do_espaco)):
    c = await criativo_mod.atualizar_opcoes(_espaco(user), req.legenda, req.usos)
    if not c:
        raise HTTPException(status_code=404, detail="Nenhum criativo cadastrado.")
    return criativo_mod.publico(c)


@app.delete("/api/robo/criativo")
async def criativo_remover(user: dict = Depends(usuario_do_espaco)):
    await criativo_mod.remover(_espaco(user))
    return {"existe": False}


@app.get("/api/criativo/{token}")
async def criativo_arquivo(token: str):
    """Público de propósito: o WhatsApp e a Meta buscam o arquivo por aqui. O código no endereço é impossível de adivinhar."""
    achado = await criativo_mod.arquivo_por_token(token)
    if not achado:
        raise HTTPException(status_code=404, detail="Arquivo não encontrado.")
    dados, mime, nome = achado
    return Response(content=dados, media_type=mime, headers={"Cache-Control": "public, max-age=3600", "Content-Disposition": f'inline; filename="{nome}"'})


@app.post("/api/robo/conversas/{cid}/criativo")
async def robo_enviar_criativo(cid: str, user: dict = Depends(usuario_do_espaco)):
    """Manda o criativo cadastrado (flyer, card de promoção) nesta conversa."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if cid.startswith(caixa_de_entrada.PREFIXO_ENVIO):
        raise HTTPException(status_code=409, detail="Esta pessoa ainda não respondeu: o criativo vai quando ela responder ou pela abordagem.")
    try:
        return await _com_o_chat_do_whatsapp(_espaco(user), await robo_service.enviar_criativo(_espaco(user), cid))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


_CARDS: Dict[str, bytes] = {}


def _card_em_cache(ramo: str, preco: str, empresa: str, arte: int = 1, titulo: str = "", itens: str = "") -> bytes:
    chave = f"{ramo}|{preco}|{empresa}|{arte}|{titulo}|{itens}"
    if chave not in _CARDS:
        if len(_CARDS) >= 60:
            _CARDS.pop(next(iter(_CARDS)))
        _CARDS[chave] = card_promocao.gerar(ramo, preco, empresa, arte, titulo, itens)
    return _CARDS[chave]


@app.get("/api/card-promocao.png")
async def card_da_promocao(ramo: str, preco: str, sig: str, empresa: str = "", arte: int = 1, titulo: str = "", itens: str = ""):
    """O card da promoção (PNG). Público de propósito: o WhatsApp e a Meta buscam a imagem por aqui; o endereço é assinado pelo sistema."""
    if not card_promocao.assinatura_valida(ramo, preco, empresa, sig, arte, titulo, itens):
        raise HTTPException(status_code=403, detail="Endereço inválido.")
    png = await asyncio.get_running_loop().run_in_executor(None, _card_em_cache, ramo, preco, empresa, arte, titulo, itens)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/api/robo/promocao/card")
async def card_de_exemplo(ramo: str = "padrao", preco: str = "347", empresa: str = "Sua Empresa", arte: int = 1, titulo: str = "", itens: str = "",
                          user: dict = Depends(usuario_do_espaco)):
    """Prévia do card na tela do robô: mostra como a promoção vai chegar ao lead."""
    ramo = ramo if (ramo in card_promocao.RAMOS or ramo == "servico") else "padrao"
    png = await asyncio.get_running_loop().run_in_executor(None, _card_em_cache, ramo, preco[:12], empresa[:40], arte if arte in (1, 2, 3, 4, 5) else 1, titulo[:60], itens[:260])
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "private, max-age=300"})


@app.get("/api/robo/promocao/artes")
async def artes_do_card(ramo: str = "padrao", user: dict = Depends(usuario_do_espaco)):
    """Quantos estilos de arte existem para este ramo (3 quando há foto do ramo; 1 no card desenhado pelo sistema)."""
    if ramo == "servico":
        return {"quantidade": 5, "com_foto": True}
    ramo = ramo if ramo in card_promocao.RAMOS else "padrao"
    return {"quantidade": card_promocao.artes_disponiveis(ramo), "com_foto": card_promocao.tem_placa(ramo)}


@app.get("/api/robo/valor/painel")
async def painel_do_valor(user: dict = Depends(usuario_do_espaco)):
    """Compara em que momento falar de valor funciona melhor (por abordagem enviada)."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    return {"momentos": await valor_momento.painel(_espaco(user))}


@app.post("/api/robo/criativo/enviar")
async def robo_criativo_por_telefone(req: PreviaPorTelefone, user: dict = Depends(usuario_do_espaco)):
    """Manda o criativo cadastrado ao contato com este telefone, de qualquer tela."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    try:
        return await robo_service.enviar_criativo_por_telefone(_espaco(user), req.telefone, req.chat_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/robo/conversas/{cid}/previa")
async def robo_enviar_previa(cid: str, user: dict = Depends(usuario_do_espaco)):
    """Cria a prévia do site deste lead (se ainda não existe) e manda o link na conversa."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if cid.startswith(caixa_de_entrada.PREFIXO_ENVIO):
        raise HTTPException(status_code=409, detail="Esta pessoa ainda não respondeu: a prévia vai quando ela responder ou pelo disparo.")
    try:
        return await _com_o_chat_do_whatsapp(_espaco(user), await robo_service.enviar_previa(_espaco(user), user.get("email", ""), cid))
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/robo/previa")
async def robo_previa_por_telefone(req: PreviaPorTelefone, user: dict = Depends(usuario_do_espaco)):
    """Manda a prévia do site ao contato com este telefone (cria o site se ainda não existe), de qualquer tela."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    try:
        return await robo_service.enviar_previa_por_telefone(_espaco(user), user.get("email", ""), req.telefone, req.chat_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@app.post("/api/robo/testar")
async def robo_testar(req: RoboTesteRequest, user: dict = Depends(usuario_do_espaco)):
    """Simulador: o robo responde sem Meta, sem envio e sem gravar.

    Serve para o dono ajustar as instrucoes antes de ligar o robo para
    clientes de verdade. Cobra o mesmo credito de uma resposta real: e a
    mesma chamada de IA.
    """
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid, email = _espaco(user), user.get("email", "")
    canal = await robo_store.canal_do_usuario(uid) or {}
    perfil = await get_profile(uid)

    mensagens = [
        {"de": "contato" if m.get("de") == "contato" else "robo", "texto": str(m.get("texto", ""))[:2000]}
        for m in req.mensagens
    ]
    if not mensagens or mensagens[-1]["de"] != "contato":
        raise HTTPException(status_code=400, detail="A última mensagem precisa ser do contato.")

    lead, raio = None, None
    if req.lead_id:
        lead = await robo_service._lead_por_id(uid, req.lead_id)
        raio = await raio_x.ler_cache(uid, req.lead_id)

    if await check_and_deduct_credits(uid, robo_service.CUSTO_RESPOSTA, email) is None:
        raise HTTPException(status_code=402, detail="Créditos insuficientes para testar o robô.")

    await robo_service._carregar_especialista(lead)
    try:
        decisao = await asyncio.wait_for(
            asyncio.to_thread(
                robo_decidir, mensagens, req.canal, perfil.model_dump(), canal, lead,
                robo_service._gerador_padrao(), raio, req.sdr,
            ),
            timeout=robo_service.PRAZO_IA + 6,
        )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="A IA demorou demais. Tente de novo.")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"A IA não respondeu: {exc}")

    return {
        "resposta": decisao.resposta,
        "mensagens": decisao.mensagens or ([decisao.resposta] if decisao.resposta else []),
        "sdr": decisao.sdr,
        "usou_dossie": bool(lead or raio),
        "passar_para_humano": decisao.passar_para_humano,
        "motivo": decisao.motivo,
        "optout": decisao.optout,
    }


# ------------------------------------------- conexao com um clique

class MetaPaginaRequest(BaseModel):
    page_id: str = Field(min_length=1, max_length=40)


class MetaWhatsAppRequest(BaseModel):
    code: str = Field(min_length=1, max_length=2000)
    waba_id: str = Field(min_length=1, max_length=40)
    phone_number_id: str = Field(min_length=1, max_length=40)


class MetaDesconectarRequest(BaseModel):
    alvo: str


class TelegramConectarRequest(BaseModel):
    token: str = Field(min_length=20, max_length=80)


@app.post("/api/robo/telegram/conectar")
async def telegram_conectar(req: TelegramConectarRequest, user: dict = Depends(usuario_do_espaco)):
    """Liga o bot do usuário (criado no @BotFather) ao robô."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    try:
        canal = await telegram_canal.conectar(canal, req.token, settings.APP_URL)
    except telegram_canal.TelegramRecusou as exc:
        raise HTTPException(status_code=400, detail=f"O Telegram recusou: {exc}")
    canal = await robo_store.substituir_canal(uid, canal)
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/telegram/desconectar")
async def telegram_desconectar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    canal = await telegram_canal.desconectar(canal)
    canal = await robo_store.substituir_canal(uid, canal)
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/telegram/{gancho}")
async def telegram_webhook(gancho: str, request: Request):
    """Mensagem chegando do Telegram.

    Sem login, de propósito: quem chama é o Telegram. O que autentica é o
    segredo que definimos no cadastro do webhook, devolvido no cabeçalho.
    Autenticada, a resposta é sempre 200 para o Telegram não reenviar.
    """
    canal = await robo_store.canal_por_gancho(gancho)
    if not canal or not telegram_canal.segredo_confere(
        canal, request.headers.get("x-telegram-bot-api-secret-token", "")
    ):
        raise HTTPException(status_code=401, detail="Assinatura inválida.")
    try:
        dados = await request.json()
    except ValueError:
        return {"ok": True}
    if not isinstance(dados, dict):
        return {"ok": True}
    for msg in telegram_canal.ler_update(dados):
        try:
            await robo_service.processar(canal, msg)
        except Exception as exc:
            print(f"Robo: falha ao processar telegram/{msg.meta_id}: {exc}")
    return {"ok": True}


# ------------------------------------------------- WhatsApp pelo computador (Conector)

class ConectorPing(BaseModel):
    numero: str = Field(default="", max_length=40)
    status: str = Field(default="", max_length=40)
    versao: str = Field(default="", max_length=20)
    lib: str = Field(default="", max_length=20)      # versão da biblioteca whatsapp-web.js instalada no computador do usuário
    # o estado da conexao, para a tela do celular mostrar o QR code ou o codigo de pareamento
    fase: str = Field(default="", max_length=20)
    qr: str = Field(default="", max_length=30000)
    codigo: str = Field(default="", max_length=20)
    mensagem: str = Field(default="", max_length=200)   # em que etapa está / por que falhou (diagnóstico)


class ConectorEspelho(BaseModel):
    chats: Optional[List[Dict[str, Any]]] = None
    chat_id: str = Field(default="", max_length=60)
    mensagens: Optional[List[Dict[str, Any]]] = None


class WhatsEnviar(BaseModel):
    texto: str = Field(min_length=1, max_length=4000)
    telefone: str = Field(default="", max_length=40)


class WhatsParear(BaseModel):
    numero: str = Field(min_length=8, max_length=24)


class ConectorMensagem(BaseModel):
    id: str = Field(min_length=1, max_length=160)
    contato: str = Field(min_length=8, max_length=40)
    nome: str = Field(default="", max_length=120)
    texto: str = Field(min_length=1, max_length=4000)
    momento: int = 0
    # so guarda: a resposta vem quando o lead parar de escrever (o Conector pede depois)
    adiar: bool = False
    # as ultimas falas deste chat no proprio WhatsApp (a oferta da previa, por exemplo): o contexto que a conversa ainda nao tem
    contexto: List[Dict[str, Any]] = Field(default_factory=list, max_length=20)


class ConectorResultado(BaseModel):
    ok: bool
    erro: str = Field(default="", max_length=300)


# A chave e conferida a cada chamada do Conector; guardar o canal por alguns
# segundos poupa leituras do Firestore (que cobra por documento lido).
_CACHE_CONECTOR: Dict[str, Any] = {}
_CACHE_CONECTOR_S = 60      # o conector pergunta a cada 3 a 90 s: com 15 s a chave era relida no banco em quase toda pergunta


async def _canal_do_conector(request: Request) -> Dict[str, Any]:
    chave = request.headers.get("x-conector-key", "")
    if not conector_whatsapp.chave_valida(chave):
        raise HTTPException(status_code=401, detail="Chave do Conector inválida.")
    h = conector_whatsapp.hash_da_chave(chave)
    quando, canal = _CACHE_CONECTOR.get(h, (0.0, None))
    if canal is None or time.monotonic() - quando > _CACHE_CONECTOR_S:
        canal = await conector_whatsapp.canal_da_chave(chave)
        if canal is None:
            _CACHE_CONECTOR.pop(h, None)
            if robo_store.firestore_falhou_agora():
                # o banco não respondeu: não dá para saber se a chave vale. Não é "revogada".
                raise HTTPException(status_code=503, detail="O LeadSage está com o banco de dados indisponível agora. O Conector tenta de novo.")
            raise HTTPException(status_code=401, detail="Chave do Conector inválida ou revogada.")
        _CACHE_CONECTOR[h] = (time.monotonic(), canal)
    return canal


async def _gravar_canal_do_conector(canal: Dict[str, Any]) -> None:
    await robo_store.substituir_canal(canal["uid"], canal)
    if canal.get("cw_hash"):
        _CACHE_CONECTOR[canal["cw_hash"]] = (time.monotonic(), canal)


MSG_BANCO_SEM_COTA = (
    "O banco de dados do LeadSage está sem cota agora (limite do plano gratuito do Firebase), "
    "e não há banco de reserva ligado. Tente de novo depois das 4h da manhã (horário de Brasília), quando a cota volta, "
    "ou ligue um banco gratuito de reserva (Supabase ou Neon) no painel da Vercel."
)


def _sem_banco_duravel() -> bool:
    """Firestore sem cota E nenhum Postgres de reserva no ar: so assim uma gravacao nao teria onde ficar."""
    return robo_store.firestore_falhou_agora() and not bancos.CONJUNTO.tem_postgres()


def _exigir_banco_disponivel() -> None:
    if _sem_banco_duravel():
        raise HTTPException(status_code=503, detail=MSG_BANCO_SEM_COTA)


@app.post("/api/robo/conector/gerar")
async def conector_gerar(user: dict = Depends(usuario_do_espaco)):
    """Cria (ou troca) a chave que liga o Conector do PC a esta conta. Aparece uma vez."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    _exigir_banco_disponivel()
    antigo = canal.get("cw_hash")
    if canal.pop("nuvem_chave", None):
        await robo_store.esquecer_nuvem(uid)  # o WhatsApp passa a ser o do computador, não o da nuvem
        _SESSOES_NUVEM.clear()
    chave = await conector_whatsapp.criar_chave(canal)
    await robo_store.registrar_ativo("conector", canal["cw_hash"], uid, canal["gancho"])
    canal = await robo_store.substituir_canal(uid, canal)
    if _sem_banco_duravel():
        # a gravação caiu no banco temporário: a chave não valeria na próxima chamada
        raise HTTPException(status_code=503, detail=MSG_BANCO_SEM_COTA)
    if antigo:
        _CACHE_CONECTOR.pop(antigo, None)
    return {"chave": chave, **robo_store.visao_publica(canal, settings.APP_URL)}


@app.post("/api/robo/nuvem/ligar")
async def nuvem_ligar(user: dict = Depends(usuario_do_espaco)):
    """O WhatsApp da conta fica ligado na nuvem: nao depende do computador nem do celular do usuario."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if not settings.WORKER_SECRET:
        raise HTTPException(status_code=409, detail="A conexão pela nuvem ainda não está ativada neste LeadSage.")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    _exigir_banco_disponivel()
    if not canal.get("nuvem_chave"):
        antigo = canal.get("cw_hash")
        chave = await conector_whatsapp.criar_chave(canal)  # a chave é do serviço da nuvem; o usuário nunca a vê
        await robo_store.registrar_ativo("conector", canal["cw_hash"], uid, canal["gancho"])
        canal["nuvem_chave"] = chave
        canal = await robo_store.substituir_canal(uid, canal)
        if _sem_banco_duravel():
            raise HTTPException(status_code=503, detail=MSG_BANCO_SEM_COTA)
        await robo_store.registrar_nuvem(uid, canal["gancho"])
        await robo_store.limpar_nuvem_sair(uid)
        await nuvem_auth.marcar_novo(uid)
        _SESSOES_NUVEM.clear()
        if antigo:
            _CACHE_CONECTOR.pop(antigo, None)
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/nuvem/desligar")
async def nuvem_desligar(user: dict = Depends(usuario_do_espaco)):
    """Desconecta o WhatsApp da nuvem e apaga a sessão guardada. É o único jeito de ele cair."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    antigo = canal.get("cw_hash")
    canal.pop("nuvem_chave", None)
    canal = await conector_whatsapp.revogar(canal)
    canal = await robo_store.substituir_canal(uid, canal)
    await robo_store.esquecer_nuvem(uid)
    # so quem clica em Desligar perde o WhatsApp: o servico da nuvem le esta marca e desconecta o numero
    await robo_store.marcar_nuvem_sair(uid)
    _SESSOES_NUVEM.clear()
    if antigo:
        _CACHE_CONECTOR.pop(antigo, None)
    return robo_store.visao_publica(canal, settings.APP_URL)


_SESSOES_NUVEM: Dict[str, Any] = {}


def _exigir_worker(request: Request) -> None:
    segredo = settings.WORKER_SECRET
    enviado = request.headers.get("x-worker-secret", "")
    if not segredo or not hmac.compare_digest(enviado.encode(), segredo.encode()):
        raise HTTPException(status_code=401, detail="Segredo inválido.")


class SessaoGuardada(BaseModel):
    blob: str = Field(max_length=950_000)


class LeaseCorpo(BaseModel):
    quem: str = Field(min_length=4, max_length=120)
    ttl_s: int = Field(default=120, ge=15, le=600)
    url: str = Field(default="", max_length=200)       # endereço público de quem pede (o navegador fala direto com quem atende)


@app.post("/api/worker/lease/{uid}")
async def worker_lease(uid: str, corpo: LeaseCorpo, request: Request):
    """Concessao do WhatsApp deste usuario para um servico da nuvem: so um serviço atende cada número por vez."""
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    return await worker_lease_mod.tomar(uid, corpo.quem, corpo.ttl_s, url=corpo.url)


@app.post("/api/worker/lease/{uid}/liberar")
async def worker_lease_liberar(uid: str, corpo: LeaseCorpo, request: Request):
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    return {"ok": await worker_lease_mod.liberar(uid, corpo.quem)}


@app.post("/api/worker/desligadas/{uid}")
async def worker_desligada(uid: str, request: Request):
    """O servico da nuvem confirma que desconectou o numero de quem pediu para desligar."""
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    await robo_store.limpar_nuvem_sair(uid)
    _SESSOES_NUVEM.clear()
    return {"ok": True}


@app.get("/api/worker/auth/{uid}")
async def worker_auth_ler(uid: str, request: Request):
    """A sessão do WhatsApp daquele usuário (já cifrada pelo serviço da nuvem; aqui é só um texto)."""
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    blob = await nuvem_auth.ler(uid)
    if blob is None:
        raise HTTPException(status_code=503, detail="Banco indisponível agora.")  # nunca "vazio" por engano
    return {"blob": blob}


@app.put("/api/worker/auth/{uid}")
async def worker_auth_gravar(uid: str, req: SessaoGuardada, request: Request):
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    await nuvem_auth.gravar(uid, req.blob)
    return {"ok": True}


@app.delete("/api/worker/auth/{uid}")
async def worker_auth_apagar(uid: str, request: Request):
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    await nuvem_auth.apagar(uid)
    await nuvem_auth.apagar(uid, "historico")  # quem desconecta leva as conversas junto
    return {"ok": True}


@app.get("/api/worker/historico/{uid}")
async def worker_historico_ler(uid: str, request: Request):
    """As conversas recentes do WhatsApp deste usuário (texto cifrado pelo serviço da nuvem): sobrevivem a reinícios."""
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    blob = await nuvem_auth.ler(uid, "historico")
    if blob is None:
        raise HTTPException(status_code=503, detail="Banco indisponível agora.")
    return {"blob": blob}


@app.put("/api/worker/historico/{uid}")
async def worker_historico_gravar(uid: str, req: SessaoGuardada, request: Request):
    _exigir_worker(request)
    if not nuvem_auth.uid_valido(uid):
        raise HTTPException(status_code=400, detail="Usuário inválido.")
    await nuvem_auth.gravar(uid, req.blob, "historico")
    return {"ok": True}


@app.get("/api/worker/sessoes")
async def worker_sessoes(request: Request):
    """Para o servico da nuvem: quem deve estar com o WhatsApp ligado, e a chave de cada um."""
    _exigir_worker(request)
    guardado = _SESSOES_NUVEM.get("lista")
    if guardado and time.monotonic() - guardado[0] < 40:
        return guardado[1]
    sessoes = []
    for uid, gancho in (await robo_store.listar_nuvem()).items():
        canal = await robo_store.canal_por_gancho(gancho)
        if canal and canal.get("nuvem_chave") and canal.get("cw_hash"):
            sessoes.append({"uid": uid, "chave": canal["nuvem_chave"]})
    if _sem_banco_duravel():
        raise HTTPException(status_code=503, detail="Banco indisponível agora.")  # o serviço não desliga ninguém
    resposta = {"sessoes": sessoes, "desligar": await robo_store.listar_nuvem_sair()}
    if _sem_banco_duravel():
        raise HTTPException(status_code=503, detail="Banco indisponível agora.")
    # Firestore sem cota, mas o Postgres de reserva respondeu: a lista só tem o que foi gravado nele. O serviço liga quem está
    # nela e NÃO para quem não aparece (esses voltam quando o Firestore voltar).
    parcial = robo_store.firestore_falhou_agora()
    resposta["parcial"] = parcial
    if not parcial:
        _SESSOES_NUVEM["lista"] = (time.monotonic(), resposta)
    return resposta


@app.post("/api/robo/conector/revogar")
async def conector_revogar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_conexao._canal(uid, user.get("email", ""))
    antigo = canal.get("cw_hash")
    canal = await conector_whatsapp.revogar(canal)
    canal = await robo_store.substituir_canal(uid, canal)
    if antigo:
        _CACHE_CONECTOR.pop(antigo, None)
    return robo_store.visao_publica(canal, settings.APP_URL)


class ConectorEnviar(BaseModel):
    lead_id: str = Field(min_length=1, max_length=160)
    nome: str = Field(default="", max_length=160)
    telefone: str = Field(min_length=3, max_length=40)
    texto: str = Field(min_length=1, max_length=4000)


@app.get("/api/robo/conector/fila")
async def conector_fila(user: dict = Depends(usuario_do_espaco)):
    """Como esta o envio de WhatsApp: Conector online, quantas esperam, quanto saiu hoje."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    canal = await robo_store.canal_do_usuario(_espaco(user)) or {}
    return await conector_whatsapp.estado_da_fila({**canal, "uid": _espaco(user)})


@app.get("/api/robo/conector/saude")
async def conector_saude(user: dict = Depends(usuario_do_espaco)):
    """Termometro de risco de banimento do numero conectado."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    canal = await robo_store.canal_do_usuario(_espaco(user)) or {}
    return await conector_whatsapp.saude({**canal, "uid": _espaco(user)})


@app.post("/api/robo/fila/{item_id}/enviar-agora")
async def fila_enviar_agora(item_id: str, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    if not await conector_whatsapp.enviar_agora(uid, item_id):
        raise HTTPException(status_code=404, detail="Esse item não está esperando para sair pelo WhatsApp.")
    canal = await robo_store.canal_do_usuario(uid) or {}
    return await conector_whatsapp.estado_da_fila({**canal, "uid": uid})


@app.post("/api/robo/conector/enviar")
async def conector_enviar(req: ConectorEnviar, user: dict = Depends(usuario_do_espaco)):
    """Uma mensagem escrita no editor, para sair pelo WhatsApp do usuário (pelo Conector)."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    if not canal.get("cw_hash"):
        raise HTTPException(status_code=409, detail="Conecte o WhatsApp pelo computador antes (Robô → Canais).")
    telefone = conector_whatsapp.telefone_whatsapp(req.telefone)
    if not 12 <= len(telefone) <= 15:
        raise HTTPException(status_code=422, detail="Telefone inválido para WhatsApp.")
    item = {
        "id": f"f_{req.lead_id}", "lead_id": req.lead_id, "nome": req.nome or telefone, "canal": "whatsapp", "assunto": "",
        "texto": req.texto.strip(), "link": "", "gancho": "", "seguimentos": [],
        "contato": {"email": "", "phone": telefone, "instagram": "", "linkedin": ""},
        "status": "pendente", "prioridade": 1, "criado": robo_store.agora(),
    }
    await fila_envio._gravar(uid, item)
    try:
        await pipeline_store.registrar(uid, {"id": req.lead_id, "company": req.nome, "name": req.nome, "phone": telefone})
    except Exception as exc:
        print(f"Conector: não registrou no pipeline: {exc}")
    return await conector_whatsapp.estado_da_fila({**canal, "uid": uid})


@app.post("/api/conector/ping")
async def conector_ping(req: ConectorPing, request: Request):
    """O Conector avisa que está vivo e qual número está ligado."""
    canal = await _canal_do_conector(request)
    agora_dt = datetime.now(timezone.utc)
    visto = conector_whatsapp._ler_data(canal.get("cw_visto"))
    mudou = (req.numero and req.numero != canal.get("cw_numero")) or (req.status != canal.get("cw_status", "")) or (req.versao != canal.get("cw_versao", "")) \
        or (req.status != "ready" and (req.mensagem or "") != canal.get("cw_etapa", ""))
    if mudou or not visto or (agora_dt - visto).total_seconds() > 80:
        canal["cw_visto"] = agora_dt.isoformat()
        canal.setdefault("cw_primeiro", canal["cw_visto"])
        if req.numero:
            canal["cw_numero"] = re.sub(r"\D", "", req.numero)[:20]
        await conector_whatsapp.restaurar_aquecimento(canal)  # reconectar o mesmo numero nao zera o aquecimento
        versao_antes = canal.get("cw_versao")
        lib_antes = canal.get("cw_lib")
        canal["cw_status"] = req.status
        canal["cw_etapa"] = "" if req.status == "ready" else (req.mensagem or "")[:200]
        canal["cw_versao"] = req.versao
        if req.lib:
            canal["cw_lib"] = req.lib[:20]                     # versão da biblioteca do WhatsApp no computador do usuário (diagnóstico)
        if (versao_antes and versao_antes != req.versao) or (req.lib and lib_antes and lib_antes != req.lib):
            # o Conector foi atualizado: o que falhou por defeito técnico dele volta para a fila e a pausa por "falhas" (que não eram do número) cai
            try:
                voltaram = await conector_whatsapp.reenfileirar_falhas_tecnicas(canal["uid"])
                if voltaram:
                    conector_whatsapp.retomar(canal)
                    print(f"Conector atualizado ({versao_antes} -> {req.versao}): {voltaram} envio(s) voltaram para a fila.")
            except Exception as exc:
                print(f"Conector: não reenfileirou as falhas técnicas: {exc}")
        await _gravar_canal_do_conector(canal)
    # a conexao mudou (QR novo, codigo, pronto): a tela do celular precisa ver
    marca = f"{req.fase}|{req.codigo}|{hashlib.md5(req.qr.encode()).hexdigest()[:8] if req.qr else ''}"
    # o estado e regravado quando muda E de tempos em tempos: se uma gravacao se perdeu (banco fora, cota), a tela volta a ver o estado certo
    marca_velha = (agora_dt - (conector_whatsapp._ler_data(canal.get("cw_marca_em")) or datetime.min.replace(tzinfo=timezone.utc))).total_seconds() > 120
    if req.fase and (marca != canal.get("cw_marca_estado") or marca_velha):
        canal["cw_marca_estado"] = marca
        canal["cw_marca_em"] = agora_dt.isoformat()
        await espelho_whatsapp.salvar_estado(canal["uid"], req.fase, req.qr, req.codigo, req.numero)
        await _gravar_canal_do_conector(canal)
    if req.fase == "pronto":
        await espelho_whatsapp.limpar_pareamento(canal["uid"], req.numero)  # o pedido de codigo ja foi atendido
    pedidos = await espelho_whatsapp.pedidos_para_o_conector(canal["uid"])
    return {"ok": True, "limite_frio": conector_whatsapp.limite_frio_do_dia(canal), "robo_ativo": bool(canal.get("ativo")), **pedidos}


@app.post("/api/conector/espelho")
async def conector_espelho(req: ConectorEspelho, request: Request):
    """O Conector manda o que o celular pediu para ver: lista de conversas e/ou mensagens de uma conversa."""
    canal = await _canal_do_conector(request)
    uid = canal["uid"]
    if req.chats is not None:
        await espelho_whatsapp.salvar_chats(uid, req.chats)
    if req.chat_id and req.mensagens is not None:
        await espelho_whatsapp.salvar_mensagens(uid, req.chat_id, req.mensagens)
    return {"ok": True}


@app.post("/api/robo/whats/teste")
async def whats_teste(user: dict = Depends(usuario_do_espaco)):
    """Manda uma mensagem do numero conectado para ele mesmo: a prova de que o envio chega no WhatsApp de verdade."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    numero = re.sub(r"\D", "", str(canal.get("cw_numero") or ""))
    if not canal.get("cw_hash") or len(numero) < 10:
        raise HTTPException(status_code=409, detail="O WhatsApp ainda não está conectado.")
    sid = await conector_whatsapp.enfileirar_resposta(
        {**canal, "uid": uid}, numero, "Teste do LeadSage: se esta mensagem chegou no seu WhatsApp, o envio está funcionando.")
    return {"id": sid}


@app.get("/api/robo/whats/teste/{sid}")
async def whats_teste_status(sid: str, user: dict = Depends(usuario_do_espaco)):
    uid = _espaco(user)
    s = await conector_whatsapp._obter_saida(uid, sid)
    if not s:
        raise HTTPException(status_code=404, detail="Teste não encontrado.")
    canal = await robo_store.canal_do_usuario(uid) or {}
    return {"status": s.get("status", ""), "erro": s.get("erro", ""), "numero": canal.get("cw_numero", "")}


@app.get("/api/robo/whats/estado")
async def whats_estado(user: dict = Depends(usuario_do_espaco)):
    """A conexao do WhatsApp vista de qualquer aparelho: QR code, codigo de pareamento, online."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    estado = await espelho_whatsapp.ler_estado(uid)
    # pistas para a tela: ha quanto tempo o servico da nuvem/Conector avisou e ha quanto tempo o estado foi gravado
    visto = conector_whatsapp._ler_data(canal.get("cw_visto"))
    visto_s = int((datetime.now(timezone.utc) - visto).total_seconds()) if visto else None
    return {"conectado": bool(canal.get("cw_hash")), "online": conector_whatsapp.online(canal), **estado,
            "visto_s": visto_s, "estado_s": espelho_whatsapp._idade_s(estado.get("em")), "nuvem": bool(canal.get("nuvem_chave"))}


def token_do_chat_nuvem(uid: str, segredo: str, validade_s: int = 12 * 3600, agora_s: Optional[int] = None) -> str:
    """Token curto que o navegador usa para falar direto com o worker da nuvem (uid.exp.assinatura)."""
    exp = int((agora_s if agora_s is not None else time.time()) + validade_s)
    sig = hmac.new(segredo.encode(), f"{uid}.{exp}".encode(), hashlib.sha256).hexdigest()
    return f"{uid}.{exp}.{sig}"


@app.get("/api/robo/whats/acesso")
async def whats_acesso(user: dict = Depends(usuario_do_espaco)):
    """Endereco e token para ler as conversas direto do worker da nuvem (nao depende do banco). Vazio fora do modo nuvem."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    if not settings.WORKER_SECRET or not canal.get("nuvem_chave"):
        return {"nuvem": False}
    # quem atende o número agora (pode ser outro serviço, em outra hospedagem, quando o principal está fora); sem isso, o endereço padrão
    url = await worker_lease_mod.endereco_de_quem_atende(uid) or settings.NUVEM_URL.rstrip("/")
    return {"nuvem": True, "url": url, "token": token_do_chat_nuvem(uid, settings.WORKER_SECRET)}


@app.post("/api/robo/conector/parear")
async def conector_parear(req: WhatsParear, user: dict = Depends(usuario_do_espaco)):
    """Conectar pelo numero do telefone: o codigo de 8 letras aparece na tela e se digita no WhatsApp."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    if not canal.get("cw_hash"):
        raise HTTPException(status_code=409, detail="Gere a chave do Conector antes (Robô → Canais).")
    try:
        numero = await espelho_whatsapp.pedir_pareamento(uid, req.numero)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    return {"numero": numero}


@app.get("/api/robo/whats/chats")
async def whats_chats(user: dict = Depends(usuario_do_espaco)):
    """A lista de conversas do WhatsApp, lida do espelho (para quem nao esta no computador do Conector)."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    uid = _espaco(user)
    await espelho_whatsapp.marcar_olhando(uid)
    chats, idade = await espelho_whatsapp.ler_chats(uid)
    canal = await robo_store.canal_do_usuario(uid) or {}
    return {"chats": chats, "idade_s": idade, "online": conector_whatsapp.online(canal), "conectado": bool(canal.get("cw_hash"))}


@app.get("/api/robo/whats/chats/{chat_id}/mensagens")
async def whats_mensagens(chat_id: str, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if not espelho_whatsapp.chat_valido(chat_id):
        raise HTTPException(status_code=400, detail="Conversa inválida.")
    uid = _espaco(user)
    await espelho_whatsapp.marcar_olhando(uid, abrir=chat_id)
    mensagens, idade = await espelho_whatsapp.ler_mensagens(uid, chat_id)
    return {"mensagens": mensagens, "idade_s": idade}


@app.post("/api/robo/whats/chats/{chat_id}/enviar")
async def whats_enviar(chat_id: str, req: WhatsEnviar, user: dict = Depends(usuario_do_espaco)):
    """Responder pelo celular: a mensagem vai para a fila e o Conector (no computador) envia."""
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if not espelho_whatsapp.chat_valido(chat_id):
        raise HTTPException(status_code=400, detail="Conversa inválida.")
    uid = _espaco(user)
    canal = await robo_store.canal_do_usuario(uid) or {}
    if not canal.get("cw_hash"):
        raise HTTPException(status_code=409, detail="O WhatsApp pelo computador não está conectado.")
    contato = req.telefone or chat_id.split("@")[0]
    try:
        await conector_whatsapp.enfileirar_resposta({**canal, "uid": uid}, contato, req.texto, chat_id=chat_id)
    except meta_canais.EnvioFalhou as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    await espelho_whatsapp.marcar_olhando(uid, abrir=chat_id)
    return {"ok": True, "online": conector_whatsapp.online(canal)}


@app.get("/api/conector/tarefas")
async def conector_tarefas(request: Request):
    canal = await _canal_do_conector(request)
    if not canal.get("cw_primeiro"):
        canal["cw_primeiro"] = datetime.now(timezone.utc).isoformat()
        await conector_whatsapp.restaurar_aquecimento(canal)
    antes = (canal.get("cw_ultimo_frio"), canal.get("cw_frio_n"), canal.get("cw_primeiro"))
    resposta = await conector_whatsapp.tarefas(canal)
    agora_dt = datetime.now(timezone.utc)
    visto = conector_whatsapp._ler_data(canal.get("cw_visto"))
    renovou = not visto or (agora_dt - visto).total_seconds() > 80
    if renovou:
        canal["cw_visto"] = agora_dt.isoformat()  # perguntar por tarefas tambem prova que esta vivo
    if renovou or antes != (canal.get("cw_ultimo_frio"), canal.get("cw_frio_n"), canal.get("cw_primeiro")):
        await _gravar_canal_do_conector(canal)
    return resposta


@app.post("/api/conector/tarefas/{tarefa_id}/resultado")
async def conector_resultado(tarefa_id: str, req: ConectorResultado, request: Request):
    canal = await _canal_do_conector(request)
    if not await conector_whatsapp.registrar_resultado(canal, tarefa_id, req.ok, req.erro):
        raise HTTPException(status_code=404, detail="Tarefa não encontrada.")
    await _gravar_canal_do_conector(canal)  # falhas seguidas e pausas ficam no canal
    return {"ok": True}


class ConectorFala(BaseModel):
    de: str = Field(pattern="^(contato|voce)$")
    texto: str = Field(max_length=1500)


class ConectorResponder(BaseModel):
    mensagens: List[ConectorFala] = Field(min_length=1, max_length=30)
    telefone: str = Field(default="", max_length=40)


@app.post("/api/conector/responder")
async def conector_responder(req: ConectorResponder, request: Request):
    """Sugere a resposta para a conversa que a extensão leu na tela. Não guarda nada."""
    canal = await _canal_do_conector(request)
    telefone = conector_whatsapp.telefone_whatsapp(req.telefone) if req.telefone else ""
    try:
        return await robo_service.responder_sem_guardar(canal, [m.model_dump() for m in req.mensagens], telefone)
    except PermissionError as exc:
        raise HTTPException(status_code=402, detail=str(exc))
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="A IA demorou para responder. Tente de novo.")
    except Exception as exc:
        print(f"Robo: falha ao sugerir resposta: {exc}")
        raise HTTPException(status_code=503, detail="Não foi possível gerar a resposta agora.")


class ConectorReprocessar(BaseModel):
    contato: str = Field(default="", max_length=40)


@app.post("/api/conector/reprocessar")
async def conector_reprocessar(req: ConectorReprocessar, request: Request):
    """O robô tenta de novo as mensagens que ficaram sem resposta (a IA falhou, o Conector estava fechado)."""
    canal = await _canal_do_conector(request)
    contato = conector_whatsapp.telefone_whatsapp(req.contato) if req.contato else ""
    try:
        return await asyncio.wait_for(robo_service.responder_pendentes(canal, contato=contato), timeout=50)
    except asyncio.TimeoutError:
        return {"processadas": 0, "respondidas": 0, "motivo": "demorou"}
    except Exception as exc:
        print(f"Robo: falha ao reprocessar pendentes: {exc}")
        return {"processadas": 0, "respondidas": 0, "motivo": "erro"}


@app.post("/api/conector/audio")
async def conector_audio(request: Request):
    """Um lead mandou ÁUDIO no WhatsApp: o serviço da nuvem envia os bytes e recebe o texto falado, de graça (Groq Whisper, Gemini de reserva).
    O corpo é o áudio puro (Content-Type: audio/ogg...). Devolve {"texto", "motor"}; texto vazio quando não havia fala."""
    await _canal_do_conector(request)
    audio = await request.body()
    if not audio:
        raise HTTPException(status_code=422, detail="Áudio vazio.")
    if len(audio) > transcricao.LIMITE_BYTES:
        raise HTTPException(status_code=413, detail="Áudio grande demais para transcrever.")
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(transcricao.transcrever, audio, request.headers.get("content-type", "audio/ogg")), timeout=45)
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="A transcrição demorou demais.")
    except transcricao.TranscricaoIndisponivel as exc:
        print(f"Áudio: sem transcrição agora ({exc})")
        raise HTTPException(status_code=503, detail="Nenhum motor conseguiu ouvir o áudio agora.")


class ConectorHumano(BaseModel):
    contato: str = Field(min_length=3, max_length=40)
    id: str = Field(default="", max_length=120)
    texto: str = Field(default="", max_length=4000)
    momento: int = 0


@app.post("/api/conector/humano")
async def conector_humano(req: ConectorHumano, request: Request):
    """O dono escreveu no celular (não foi o robô nem a tela): o robô pausa nessa conversa até a pessoa ligá-lo de novo."""
    canal = await _canal_do_conector(request)
    contato = conector_whatsapp.telefone_whatsapp(req.contato)
    if not 10 <= len(contato) <= 15:
        raise HTTPException(status_code=422, detail="Número de contato inválido.")
    try:
        conversa = await robo_service.humano_respondeu(canal, contato, req.texto, req.id, req.momento)
    except Exception as exc:
        print(f"Robo: falha ao registrar a resposta humana {req.id}: {exc}")
        return {"ok": False}
    return {"ok": True, "pausado": not conversa.get("robo_ativo", True)}


@app.post("/api/conector/mensagem")
async def conector_mensagem(req: ConectorMensagem, request: Request):
    """Um lead respondeu no WhatsApp do usuário. O robô decide e enfileira a resposta."""
    canal = await _canal_do_conector(request)
    contato = conector_whatsapp.telefone_whatsapp(req.contato)
    if not 10 <= len(contato) <= 15:
        raise HTTPException(status_code=422, detail="Número de contato inválido.")
    canal["cw_atividade"] = datetime.now(timezone.utc).isoformat()
    await _gravar_canal_do_conector(canal)
    msg = meta_canais.Recebida(canal="whatsapp", contato=contato, nome=req.nome.strip(),
                               texto=req.texto.strip(), meta_id=req.id, momento=req.momento)
    try:
        conversa = await robo_service.processar(canal, msg, adiar=req.adiar, contexto=req.contexto)
    except Exception as exc:
        print(f"Robo: falha ao processar mensagem do conector {req.id}: {exc}")
        return {"ok": False}
    if req.adiar:
        return {"ok": True, "adiado": True, "respondeu": False}
    mensagens = conversa.get("mensagens") or []
    return {
        "ok": True,
        "precisa_humano": bool(conversa.get("precisa_humano")),
        # o Conector mostra isto na janela dele: "o robô respondeu" ou por que ficou quieto
        "respondeu": bool(mensagens) and mensagens[-1].get("de") == "robo",
        # a IA falhou desta vez: o Conector pede para tentar de novo em instantes
        "tentar_de_novo": bool(conversa.get("falhas_ia")) and not conversa.get("precisa_humano"),
        "silencio": conversa.get("silencio", "") or ("Esta pessoa pediu para não receber mensagens." if conversa.get("optout") else ""),
    }


@app.get("/api/robo/meta/disponivel")
async def meta_disponivel(user: dict = Depends(usuario_do_espaco)):
    """Diz a tela quais botoes mostrar. Sem app da Meta configurado no
    sistema, so o modo manual existe."""
    return {
        **meta_oauth.disponivel(),
        "faltando": meta_oauth.faltando_configurar(),
        "webhook_url": f"{settings.APP_URL.rstrip('/')}/api/robo/meta/webhook",
        "retorno_url": meta_oauth.redirect_uri(),
        "app_id": settings.META_APP_ID,
        "wa_config_id": settings.META_WA_CONFIG_ID,
    }


@app.get("/api/robo/meta/conectar")
async def meta_conectar(user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if not meta_oauth.disponivel()["facebook"]:
        raise HTTPException(status_code=503, detail="A conexão com o Facebook ainda não foi ativada no sistema.")
    return {"url": meta_oauth.url_de_login(_espaco(user))}


@app.get("/api/robo/meta/retorno")
async def meta_retorno(request: Request):
    """Para onde o Facebook devolve o navegador depois do login.

    Sem login nosso: quem chega aqui e o navegador vindo do Facebook. Quem
    e o usuario sai do `state` assinado — e por isso ele tem assinatura e
    validade. A resposta e sempre um redirecionamento de volta ao app,
    com o resultado na URL, porque a pessoa esta olhando para esta tela.
    """
    q = request.query_params
    destino = f"{settings.APP_URL}/?tela=robo&meta="

    if q.get("error"):
        motivo = q.get("error_description") or "A conexão foi cancelada."
        return RedirectResponse(destino + "erro&msg=" + _quote(motivo[:200]))
    try:
        uid = meta_oauth.ler_state(q.get("state", ""))
        token = await meta_oauth.trocar_codigo(q.get("code", ""))
        await robo_conexao.lembrar_quem_autorizou(uid, await meta_oauth.quem_autorizou(token))
        paginas = await meta_oauth.listar_paginas(token)
        if not paginas:
            return RedirectResponse(destino + "erro&msg=" + _quote(
                "Nenhuma página do Facebook foi autorizada. Conecte de novo e marque a página da sua empresa."))
        canal = await robo_conexao.guardar_paginas(uid, paginas)
    except (meta_oauth.MetaRecusou, LookupError) as exc:
        return RedirectResponse(destino + "erro&msg=" + _quote(str(exc)[:200]))

    return RedirectResponse(destino + ("escolher" if canal.get("paginas_pendentes") else "ok"))


@app.post("/api/robo/meta/pagina")
async def meta_escolher_pagina(req: MetaPaginaRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    try:
        canal = await robo_conexao.escolher_pagina(_espaco(user), req.page_id)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=502, detail=f"A Meta recusou: {exc}")
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/meta/whatsapp")
async def meta_conectar_whatsapp(req: MetaWhatsAppRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    if not meta_oauth.disponivel()["whatsapp"]:
        raise HTTPException(status_code=503, detail="A conexão do WhatsApp ainda não foi ativada no sistema.")
    try:
        dados = await meta_oauth.concluir_whatsapp(req.code, req.waba_id, req.phone_number_id)
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=502, detail=f"A Meta recusou: {exc}")
    canal = await robo_conexao.conectar_whatsapp(_espaco(user), user.get("email", ""), dados)
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/meta/desconectar")
async def meta_desconectar(req: MetaDesconectarRequest, user: dict = Depends(usuario_do_espaco)):
    await exigir_recurso(user, "robo_ia", "O robô de atendimento")
    try:
        canal = await robo_conexao.desconectar(_espaco(user), req.alvo)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return robo_store.visao_publica(canal, settings.APP_URL)


@app.post("/api/robo/meta/exclusao")
async def meta_exclusao(request: Request):
    """Pedido de exclusao de dados da Meta (Data Deletion Callback).

    Chega quando alguem remove o LeadSage da propria conta do Facebook. A
    Meta exige que o app apague o que recebeu dela e devolva um endereco
    onde a pessoa acompanha o pedido, com um codigo de confirmacao.
    """
    formulario = await request.form()
    try:
        dados = meta_oauth.ler_signed_request(str(formulario.get("signed_request", "")))
    except meta_oauth.MetaRecusou as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    codigo = uuid.uuid4().hex[:16]
    apagadas = await robo_conexao.excluir_por_pedido_da_meta(str(dados.get("user_id", "")))
    await robo_store.registrar_exclusao(codigo, apagadas)
    return {
        "url": f"{settings.APP_URL}/api/robo/meta/exclusao/{codigo}",
        "confirmation_code": codigo,
    }


@app.get("/api/robo/meta/exclusao/{codigo}")
async def meta_exclusao_status(codigo: str):
    """Onde a pessoa confere que a exclusao foi feita. Sem login."""
    registro = await robo_store.ler_exclusao(codigo)
    if not registro:
        corpo = "<h1>Pedido não encontrado</h1><p>Confira o código de confirmação.</p>"
    else:
        corpo = (
            "<h1>Dados excluídos</h1>"
            f"<p>Pedido <b>{codigo}</b> concluído em {registro.get('em', '')[:10]}.</p>"
            "<p>O LeadSage apagou os acessos à sua página, Instagram e WhatsApp e as "
            "conversas recebidas por eles.</p>"
        )
    return Response(
        content=f'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
                f'<title>Exclusão de dados — LeadSage</title>'
                f'<body style="font-family:system-ui;max-width:560px;margin:48px auto;padding:0 16px;color:#1f2937">'
                f'{corpo}</body>',
        media_type="text/html; charset=utf-8",
    )


@app.get("/api/robo/meta/webhook")
async def meta_webhook_verificacao(request: Request):
    """Aperto de mao do webhook do app do LeadSage (um so, para todos)."""
    q = request.query_params
    if (
        settings.META_VERIFY_TOKEN
        and q.get("hub.mode") == "subscribe"
        and hmac_igual(q.get("hub.verify_token", ""), settings.META_VERIFY_TOKEN)
    ):
        return Response(content=q.get("hub.challenge", ""), media_type="text/plain")
    raise HTTPException(status_code=403, detail="Verificação recusada.")


@app.post("/api/robo/meta/webhook")
async def meta_webhook(request: Request):
    """Todas as mensagens de todos os clientes conectados pelo app.

    Assinado com o segredo do app do sistema. Cada pedaco e roteado pelo
    ativo que recebeu a mensagem (pagina, Instagram ou numero) ate o
    cliente dono dele; ativo desconhecido e ignorado em silencio — pode
    ser alguem que desconectou e a Meta ainda nao parou de mandar.
    """
    corpo = await request.body()
    if not meta_canais.assinatura_confere(
        corpo, request.headers.get("x-hub-signature-256", ""), settings.META_APP_SECRET
    ):
        raise HTTPException(status_code=401, detail="Assinatura inválida.")
    try:
        dados = json.loads(corpo or b"{}")
    except ValueError:
        return {"ok": True}

    for tipo, ativo_id, pedaco in robo_conexao.dividir_por_ativo(dados):
        canal = await robo_store.canal_por_ativo(tipo, ativo_id)
        if not canal:
            continue
        for msg in meta_canais.ler_eventos(pedaco, canal):
            try:
                await robo_service.processar(canal, msg)
            except Exception as exc:
                print(f"Robo: falha ao processar {msg.canal}/{msg.meta_id}: {exc}")
    return {"ok": True}


# ------------------------------------------------------------- raio-x

class RaioXRequest(BaseModel):
    place_id: str = Field(pattern=r"^[A-Za-z0-9_-]{10,200}$")
    website: Optional[str] = Field(default="", max_length=500)
    instagram: Optional[str] = Field(default="", max_length=200)
    # refazer mesmo com o guardado ainda valido (cobra de novo)
    refazer: bool = False
    # o que a tela ja sabe do lead; alimenta a abordagem personalizada
    lead: Optional[Dict[str, Any]] = None


def raio_x_contexto(lead: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Só os campos que a abordagem usa, com tamanho limitado: o corpo vem do
    navegador e vai para dentro de um prompt."""
    lead = lead or {}
    texto = {k: str(lead.get(k) or "")[:160] for k in
             ("id", "company", "name", "niche", "city", "neighborhood", "best_channel", "phone", "email", "location", "address")}
    numeros = {k: lead.get(k) for k in ("rating", "rating_count") if isinstance(lead.get(k), (int, float))}
    return {**texto, **numeros, "whatsapp": bool(lead.get("whatsapp"))}


@app.post("/api/raio-x")
async def gerar_raio_x(req: RaioXRequest, user: dict = Depends(usuario_do_espaco)):
    """O lead a fundo: Google Meu Negocio, site, Instagram e quem cuida.

    Cobra 1 credito na primeira vez e guarda por 7 dias: reabrir o lead
    nao gasta de novo. O custo existe porque o detalhe do Google e uma
    consulta por lugar, ao contrario da busca, que traz 20 por consulta.
    """
    uid, email = user.get("uid"), user.get("email", "")

    if not req.refazer:
        guardado = await raio_x.ler_cache(uid, req.place_id)
        if guardado:
            return {**raio_x.completar(guardado), "do_cache": True}

    if await check_and_deduct_credits(_espaco(user), 1, email) is None:
        raise HTTPException(status_code=402, detail="Créditos insuficientes para o raio-x.")

    canal = await robo_store.canal_do_usuario(_espaco(user)) or {}
    perfil_rx = await get_profile(uid)
    canal = {**canal, "_remetente": perfil_rx.company_name or perfil_rx.name or "",
             "_produto": perfil_rx.product_description or ""}
    try:
        dados = await asyncio.wait_for(
            raio_x.montar(req.place_id, req.website or "", req.instagram or "", canal,
                          raio_x_contexto(req.lead)),
            timeout=55,
        )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="O raio-x demorou demais. Tente de novo.")

    await raio_x.gravar_cache(uid, req.place_id, dados)
    return {**dados, "do_cache": False}


@app.get("/api/imagens")
async def imagens(nicho: str = "", termo: str = "", user: dict = Depends(usuario_do_espaco)):
    """Fotos profissionais do ramo para montar o site. Sem custo de credito:
    sao bancos gratuitos, e foto e o que tira o site da cara de rascunho."""
    return await banco_imagens.buscar(nicho=nicho[:80], termo=termo[:80])


@app.get("/api/place-photo")
async def place_photo(name: str):
    """Serve a foto do Google Maps sem expor a chave da API.

    O avatar antes vinha como URL direta com `key=<GOOGLE_MAPS_API_KEY>`
    embutida, ou seja, a chave ia no HTML de todo usuario.
    """
    # Regex em vez de so checar o prefixo: `name` entra numa URL, entao
    # "places/../../algo" poderia sair do caminho pretendido.
    if not PLACE_PHOTO_RE.fullmatch(name):
        raise HTTPException(status_code=400, detail="Referência de foto inválida.")
    if not settings.GOOGLE_MAPS_API_KEY:
        raise HTTPException(status_code=503, detail="Chave do Google Maps nao configurada.")

    url = f"https://places.googleapis.com/v1/{name}/media"
    params = {"maxHeightPx": 400, "maxWidthPx": 400, "key": settings.GOOGLE_MAPS_API_KEY}
    try:
        async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as client:
            resp = await client.get(url, params=params)
    except Exception:
        raise HTTPException(status_code=502, detail="Falha ao buscar a foto.")

    if resp.status_code != 200:
        raise HTTPException(status_code=resp.status_code, detail="Foto indisponivel.")

    return Response(
        content=resp.content,
        media_type=resp.headers.get("content-type", "image/jpeg"),
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.delete("/api/history/{search_id}")
async def delete_search_history(
    search_id: str,
    user: dict = Depends(usuario_do_espaco),
    db: AsyncSession = Depends(get_db),
):
    """Apaga uma busca do historico e os leads que vieram dela.

    O filtro por owner_uid impede apagar o historico de outro usuario.
    """
    uid = _espaco(user)
    result = await db.execute(
        select(DBSearchHistory).where(
            DBSearchHistory.id == search_id, DBSearchHistory.owner_uid == uid
        )
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Busca nao encontrada.")

    leads = await db.execute(
        select(DBLead).where(DBLead.search_id == search_id, DBLead.owner_uid == uid)
    )
    for lead in leads.scalars().all():
        await db.delete(lead)

    await db.delete(entry)
    await db.commit()
    return {"status": "deleted", "id": search_id}


@app.delete("/api/history")
async def clear_search_history(
    user: dict = Depends(usuario_do_espaco),
    db: AsyncSession = Depends(get_db),
):
    """Limpa o historico inteiro e os leads que vieram das buscas.

    Leads que a pessoa ja salvou em "Meus Leads" ficam no pipeline do
    servidor (que e separado) e nao sao tocados aqui.
    """
    uid = _espaco(user)
    historico = await db.execute(select(DBSearchHistory).where(DBSearchHistory.owner_uid == uid))
    entradas = historico.scalars().all()
    for entrada in entradas:
        leads = await db.execute(
            select(DBLead).where(DBLead.search_id == entrada.id, DBLead.owner_uid == uid)
        )
        for lead in leads.scalars().all():
            await db.delete(lead)
        await db.delete(entrada)
    await db.commit()
    return {"status": "cleared", "removidas": len(entradas)}


@app.get("/api/suggested-niches")
def get_suggested_niches():
    return [
        {"niche": "Farmacêuticos", "icon": "Pill", "count": "1,420+", "avg_score": 96, "locations": ["Botucatu", "São Paulo", "Campinas"]},
        {"niche": "Médicos & Clínicas", "icon": "Stethoscope", "count": "2,850+", "avg_score": 98, "locations": ["Botucatu", "Ribeirão Preto", "Curitiba"]},
        {"niche": "Dentistas & Ortodontia", "icon": "Smile", "count": "1,180+", "avg_score": 94, "locations": ["Botucatu", "Bauru", "Sorocaba"]},
        {"niche": "Corretores de Imóveis", "icon": "Home", "count": "3,400+", "avg_score": 91, "locations": ["Botucatu", "São Paulo", "Santos"]},
        {"niche": "Advogados Empresariais", "icon": "Briefcase", "count": "990+", "avg_score": 95, "locations": ["Botucatu", "São José dos Campos", "Belo Horizonte"]}
    ]


from app import admin_painel, avisos_push, equipe, nuvem_auth  # noqa: E402
app.include_router(admin_painel.router)
app.include_router(equipe.router)
app.include_router(avisos_push.router)


from app import spa  # noqa: E402


@app.get("/", include_in_schema=False)
def raiz():
    """Com o app compilado (Render) a raiz e a tela; sem ele (dev, testes), o estado do servico."""
    from fastapi.responses import FileResponse
    pasta = spa.pasta_do_app()
    if pasta is not None:
        return FileResponse(pasta / "index.html", headers={"Cache-Control": "no-cache"})
    return read_root()


# o app compilado (so liga quando LEADSAGE_DIST existe: hospedagem de servico unico, ex. Render). Tem de ser a ULTIMA rota.
spa.montar(app)
