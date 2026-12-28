"""Fila de envio: o robô prepara a abordagem de cada lead e entrega no canal certo.

Nem todo canal permite que um robô fale primeiro, e a fila existe para dizer
a verdade sobre isso em vez de fingir:

- **e-mail**: o robô envia de verdade (SMTP do próprio usuário), com limite
  diário e opção de sair no rodapé;
- **WhatsApp, Instagram e LinkedIn**: o robô escreve a mensagem, deixa o link
  pronto e a pessoa só aperta enviar. Nenhuma dessas três plataformas deixa um
  robô abrir conversa fria sem custo (WhatsApp) ou sem risco para a conta
  (Instagram e LinkedIn não têm API para isso).

Cada item da fila é uma mensagem pronta, com o canal, o texto e o link. Ao
marcar como enviado, o card do lead anda no pipeline para "Contato Enviado".
"""
import asyncio
import re
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple
from urllib.parse import quote

from sqlalchemy import select

from app import pipeline_store
from app.database import AsyncSessionLocal, DBRobo
from app.firebase_config import db as firestore_db
from app import robo_store
from app.robo_store import agora
agora_iso = agora  # (o parametro `agora` de promover_seguimentos e um datetime)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")

LIMITE_EMAIL_DIA = 40
LOTE_MAXIMO = 8
STATUS = ("rascunho", "pendente", "enviado", "pulado", "aguardando_limite", "falhou")
# mensagens que ainda podem ser corrigidas antes de sair
EDITAVEIS = ("rascunho", "pendente", "aguardando_limite", "falhou")

RODAPE_SAIR = "\n\n—\nSe preferir não receber mais mensagens, é só responder SAIR."   # só para reconhecer e tirar de rascunhos antigos

ROTULO_CANAL = {
    "email": "E-mail",
    "whatsapp": "WhatsApp",
    "instagram_direct": "Instagram",
    "linkedin_msg": "LinkedIn",
}


# ------------------------------------------------------------------ canais

def _tem_telefone(lead: Dict[str, Any]) -> bool:
    return len(re.sub(r"\D", "", lead.get("phone") or "")) >= 10


def _instagram(lead: Dict[str, Any]) -> str:
    return (lead.get("instagram") or (lead.get("socials") or {}).get("instagram") or "").strip()


def _linkedin(lead: Dict[str, Any]) -> str:
    return ((lead.get("socials") or {}).get("linkedin") or "").strip()


def escolher_canal(lead: Dict[str, Any]) -> Optional[str]:
    """O melhor canal que este lead permite.

    E-mail primeiro: é o único que o robô envia sozinho e sem custo extra.
    Depois WhatsApp (o que mais responde no Brasil), Instagram e LinkedIn.
    """
    if EMAIL_RE.match((lead.get("email") or "").strip()):
        return "email"
    if _tem_telefone(lead):
        return "whatsapp"
    if _instagram(lead):
        return "instagram_direct"
    if _linkedin(lead):
        return "linkedin_msg"
    return None


def link_do_canal(canal: str, lead: Dict[str, Any], texto: str) -> str:
    """O link que abre a conversa já no lugar certo, ou vazio."""
    from app.dispatcher import link_instagram_dm, link_linkedin_dm

    if canal == "whatsapp":
        digitos = re.sub(r"\D", "", lead.get("phone") or "")
        return f"https://wa.me/{digitos}?text={quote(texto[:1500])}" if digitos else ""
    if canal == "instagram_direct":
        return link_instagram_dm(_instagram(lead))
    if canal == "linkedin_msg":
        return link_linkedin_dm(_linkedin(lead))[0]
    return ""


def sem_rodape_de_saida(texto: str) -> str:
    """A abordagem NUNCA leva o aviso "responda SAIR" (parece disparo em massa). Tira o aviso de rascunhos feitos antes desta regra.
    Quem escreve SAIR por conta própria continua sendo atendido: o robô marca que não quer receber mais."""
    t = str(texto or "")
    if "responder SAIR" not in t:
        return t
    return re.sub(r"\s*(?:—\s*)?\n?[^\n]*responder SAIR[^\n]*\s*$", "", t).rstrip()


# ------------------------------------------------------------ armazenamento

def _chave(uid: str, item_id: str) -> str:
    return f"fila:{uid}:{item_id}"


def _doc(uid: str, item_id: str):
    return firestore_db.collection("users").document(uid).collection("fila_envio").document(item_id)


async def _gravar(uid: str, item: Dict[str, Any]) -> None:
    item["atualizado"] = agora()
    if firestore_db is not None and not robo_store._sql_primeiro():
        try:
            _doc(uid, item["id"]).set(item)
            return
        except Exception as exc:
            print(f"Falha ao gravar a fila: {exc}")
    chave = _chave(uid, item["id"])
    async with AsyncSessionLocal() as s:
        row = (await s.execute(select(DBRobo).where(DBRobo.chave == chave))).scalar_one_or_none()
        if row:
            row.data = item
            row.atualizado = item["atualizado"]
        else:
            s.add(DBRobo(chave=chave, uid=uid, tipo="fila", data=item, atualizado=item["atualizado"]))
        await s.commit()


def _sem_aviso(item: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Rascunhos e pendentes escritos antes da regra "sem responda SAIR" perdem o aviso ao serem lidos (o que já foi enviado fica como está)."""
    if item and item.get("status") in ("rascunho", "pendente", "aguardando_limite") and "responder SAIR" in str(item.get("texto") or ""):
        item = {**item, "texto": sem_rodape_de_saida(item["texto"])}
    return item


async def obter(uid: str, item_id: str) -> Optional[Dict[str, Any]]:
    return _sem_aviso(await _obter_bruto(uid, item_id))


async def _obter_bruto(uid: str, item_id: str) -> Optional[Dict[str, Any]]:
    async with AsyncSessionLocal() as s:
        row = (await s.execute(select(DBRobo).where(DBRobo.chave == _chave(uid, item_id)))).scalar_one_or_none()
        no_sql = dict(row.data or {}) if row else None
    if no_sql and robo_store._sql_primeiro():
        return no_sql
    if firestore_db is not None:
        try:
            doc = _doc(uid, item_id).get()
            return doc.to_dict() if doc.exists else no_sql
        except Exception as exc:
            print(f"Falha ao ler a fila: {exc}")
    return no_sql


async def listar(uid: str) -> List[Dict[str, Any]]:
    itens: List[Dict[str, Any]] = []
    lido = False
    sql_principal = robo_store._sql_primeiro()
    if firestore_db is not None and (not sql_principal or not await robo_store._sql_get(f"sistema:fila_quente:{uid}")):
        try:
            itens = [d.to_dict() for d in firestore_db.collection("users").document(uid).collection("fila_envio").stream()]
            lido = True
            if sql_principal:
                # primeira vez com o SQL como principal: copia os itens antigos (uma leitura so) e nunca mais le o Firestore
                for i in itens:
                    if i.get("id"):
                        await robo_store._espelhar_sql(_chave(uid, i["id"]), uid, "fila", i)
                await robo_store._espelhar_sql(f"sistema:fila_quente:{uid}", uid, "sistema", {"em": agora()})
        except Exception as exc:
            print(f"Falha ao listar a fila: {exc}")
    if not lido or sql_principal:
        async with AsyncSessionLocal() as s:
            rows = (await s.execute(select(DBRobo).where(DBRobo.uid == uid, DBRobo.tipo == "fila"))).scalars().all()
            itens = [dict(r.data or {}) for r in rows]
    itens = [_sem_aviso(i) for i in itens]
    itens.sort(key=lambda i: i.get("criado") or "", reverse=True)
    return itens


_FILA_NO_SQL: set = set()   # quem já teve a fila antiga copiada do Firestore para o SQL (não confere de novo a cada pergunta do conector)


async def listar_abertos(uid: str, canal: str, status: Any) -> List[Dict[str, Any]]:
    """Os itens da fila de um canal em certos estados, sem baixar o histórico inteiro (o conector pergunta o dia todo).

    Com o SQL como principal e a fila já copiada do Firestore, o filtro é feito no banco; no resto, o jeito completo de `listar`."""
    estados = list(status)
    if robo_store._sql_primeiro():
        if firestore_db is None or uid in _FILA_NO_SQL:
            return await robo_store._sql_listar_abertos(uid, "fila", estados, canal)
        if await robo_store._sql_get(f"sistema:fila_quente:{uid}"):
            _FILA_NO_SQL.add(uid)
            return await robo_store._sql_listar_abertos(uid, "fila", estados, canal)
    return [i for i in await listar(uid) if i.get("canal") == canal and i.get("status") in estados]


def _hoje_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def emails_enviados_hoje(itens: List[Dict[str, Any]]) -> int:
    hoje = _hoje_utc()
    return sum(1 for i in itens if i.get("canal") == "email" and i.get("status") == "enviado"
               and str(i.get("enviado_em") or "").startswith(hoje))


def resumo(itens: List[Dict[str, Any]]) -> Dict[str, Any]:
    enviados_hoje = emails_enviados_hoje(itens)
    return {
        "rascunhos": sum(1 for i in itens if i.get("status") == "rascunho"),
        "pendentes": sum(1 for i in itens if i.get("status") == "pendente"),
        "aguardando_limite": sum(1 for i in itens if i.get("status") == "aguardando_limite"),
        "enviados": sum(1 for i in itens if i.get("status") == "enviado"),
        "email_hoje": enviados_hoje,
        "limite_email_dia": LIMITE_EMAIL_DIA,
        "email_restante": max(0, LIMITE_EMAIL_DIA - enviados_hoje),
    }


# ----------------------------------------------------------------- preparo

Gerar = Callable[[Dict[str, Any], str], Awaitable[Dict[str, Any]]]
EnviarEmail = Callable[[Dict[str, Any], str, str], Awaitable[str]]
PodeEnviar = Callable[[], Awaitable[bool]]
Cobrar = Callable[[], Awaitable[None]]


def _chave_do_telefone(bruto: Any) -> str:
    return pipeline_store.chave_do_telefone(bruto)


def ja_enviados(itens: List[Dict[str, Any]]) -> Dict[str, List[str]]:
    """Quem ja recebeu pela fila: ids dos leads e chaves dos telefones, do historico INTEIRO (a tela so recebe os itens mais novos)."""
    feitos = [i for i in itens if i.get("status") in ("enviado", "enviando")]
    return {"leads": sorted({str(i["lead_id"]) for i in feitos if i.get("lead_id")}),
            "telefones": sorted({k for k in (_chave_do_telefone((i.get("contato") or {}).get("phone")) for i in feitos) if k})}


def _telefone_com_pais(bruto: Any) -> str:
    d = re.sub(r"\D", "", str(bruto or ""))
    return "55" + d if len(d) in (10, 11) else d


async def historico_do_contato(uid: str, lead: Dict[str, Any], canal: str, existentes: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Ja falamos com este numero (ou e-mail)? Devolve {quando, como, respondeu, optout} ou nada.

    Olha o que ja saiu pela fila (de qualquer lead com o mesmo numero), a conversa do WhatsApp e o pipeline.
    """
    lid = str(lead.get("id") or "")
    telefone, email = lead.get("phone") or "", str(lead.get("email") or "").strip().lower()
    chave = _chave_do_telefone(telefone)
    quando, como = "", ""
    for i in existentes:
        if i.get("status") != "enviado" or i.get("canal") != canal:
            continue
        contato = i.get("contato") or {}
        mesmo = (canal == "email" and email and str(contato.get("email") or "").strip().lower() == email) or \
                (canal == "whatsapp" and chave and _chave_do_telefone(contato.get("phone")) == chave) or \
                (canal not in ("email", "whatsapp") and i.get("lead_id") == lid)
        if mesmo and (i.get("enviado_em") or "") >= quando:
            quando, como = i.get("enviado_em") or "", canal
    respondeu = optout = False
    if canal == "whatsapp" and telefone:
        conversa = await robo_store.obter_conversa(uid, robo_store.id_da_conversa("whatsapp", _telefone_com_pais(telefone)))
        if conversa and conversa.get("mensagens"):
            optout = bool(conversa.get("optout"))
            respondeu = any(m.get("de") == "contato" for m in conversa["mensagens"])
            if any(m.get("de") in ("robo", "voce") for m in conversa["mensagens"]):
                como = como or "whatsapp"
                quando = max(quando, str(conversa.get("atualizado") or ""))
        optout = optout or await robo_store.saiu_do_whatsapp(uid, telefone)       # o mesmo número com ou sem o 9 na frente
    if not quando and not optout:
        item = await pipeline_store.obter(uid, lid)
        if item and (pipeline_store.etapa_valida(item.get("etapa", "")) or "Novo Lead") != "Novo Lead":
            como, quando = canal, str(item.get("atualizado") or item.get("criado") or "") or agora()
            respondeu = respondeu or item.get("etapa") == "Respondeu"
    if not (quando or optout):
        return None
    return {"quando": quando, "como": como or canal, "respondeu": respondeu, "optout": optout}


async def _ja_contatado(uid: str, lead_id: str, existentes: List[Dict[str, Any]]) -> str:
    """Motivo para não preparar de novo, ou vazio. Quem JA recebeu mensagem NAO entra aqui: volta para a revisão com um aviso."""
    for i in existentes:
        if i.get("lead_id") == lead_id and i.get("status") in ("rascunho", "pendente", "aguardando_limite"):
            return "já está na fila"
    return ""


# ------------------------------------------------------------ quem já foi abordado (por qualquer caminho)

_ULTIMA_RECONCILIACAO: Dict[str, float] = {}
RECONCILIAR_A_CADA_S = 60.0


async def contatos_ja_abordados(uid: str) -> Dict[str, str]:
    """{chave do telefone: de onde se sabe}: quem já tem conversa ou chat de WhatsApp com este usuário.

    A fila só sabe o que ela mesma enviou. Mensagem mandada pelo celular, pela tela de Conversas ou por um envio cujo resultado não voltou
    não aparece nela: o lead seguia na lista para receber outra abordagem. Aqui o que vale é o que as conversas e o WhatsApp mostram."""
    from app import espelho_whatsapp

    achados: Dict[str, str] = {}

    def anotar(telefone: Any, origem: str) -> None:
        chave = _chave_do_telefone(telefone)
        if chave and chave not in achados:
            achados[chave] = origem

    try:
        for c in await robo_store.listar_conversas(uid):
            if c.get("canal") == "whatsapp" and (c.get("total") or c.get("ultima")):
                anotar(c.get("contato"), "conversa")
    except Exception as exc:
        print(f"Fila: nao leu as conversas: {type(exc).__name__}: {exc}")
    try:
        chats, _ = await espelho_whatsapp.ler_chats(uid, qualquer_idade=True)
        for ch in chats:
            cid = str(ch.get("id") or "")
            if cid.endswith("@c.us") and not ch.get("grupo"):
                anotar(cid.split("@")[0], "whatsapp")
            elif cid.endswith("@lid"):
                anotar(ch.get("telefone"), "whatsapp")        # contato novo: o id e interno do WhatsApp; o numero vem a parte
    except Exception as exc:
        print(f"Fila: nao leu o espelho do WhatsApp: {type(exc).__name__}: {exc}")
    return achados


async def _retorno_ainda_vale(uid: str, item: Dict[str, Any]) -> bool:
    """Retorno pedido pela pessoa para quem JÁ tem conversa: a conversa existir não o derruba, mas uma resposta (ou SAIR) depois de escrito, sim."""
    if not item.get("retorno") or await robo_store.saiu_do_whatsapp(uid, (item.get("contato") or {}).get("phone") or ""):
        return False
    conversa = await robo_store.obter_conversa(uid, robo_store.id_da_conversa("whatsapp", _telefone_com_pais((item.get("contato") or {}).get("phone"))))
    if not conversa:
        return True
    escrito = _quando(item.get("criado"))
    falas = [_quando(m.get("em")) for m in conversa.get("mensagens") or [] if m.get("de") == "contato"]
    return not conversa.get("optout") and not any(f and escrito and f > escrito for f in falas)


async def guardar_rascunho(uid: str, lead: Dict[str, Any], texto: str, origem: str = "", substituir: bool = False) -> Dict[str, Any]:
    """Põe na fila, SEMPRE como rascunho, um texto já escrito. Nada sai sem a pessoa aprovar na Fila de envio.

    Devolve {"resultado": "criado" | "atualizado" | "ja_tem_rascunho" | "recusado", "motivo", "item_id"}."""
    lid, corpo = str(lead.get("id") or ""), sem_rodape_de_saida(texto).strip()[:1500]
    if not lid or not corpo:
        return {"resultado": "recusado", "motivo": "Falta o lead ou a mensagem.", "item_id": ""}
    from app.ai_sdr import _SE_DIZ_ROBO
    if _SE_DIZ_ROBO.search(corpo):
        return {"resultado": "recusado", "motivo": "A mensagem se apresenta como robô ou assistente virtual. Consulte de novo antes de pôr na fila.", "item_id": ""}
    canal = "whatsapp" if _tem_telefone(lead) else escolher_canal(lead)      # os textos da equipe são escritos para o WhatsApp
    if not canal:
        return {"resultado": "recusado", "motivo": "Esse lead não tem telefone, e-mail, Instagram nem LinkedIn.", "item_id": ""}
    itens = await listar(uid)
    antes = await historico_do_contato(uid, lead, canal, itens)
    if antes and antes.get("optout"):
        return {"resultado": "recusado", "motivo": "Essa pessoa pediu para não receber mais mensagens.", "item_id": ""}
    aberto = next((i for i in itens if i.get("lead_id") == lid and i.get("status") in ("rascunho", "pendente", "aguardando_limite", "enviando")), None)
    if aberto and aberto["status"] != "rascunho":
        return {"resultado": "recusado", "motivo": "Já há uma mensagem aprovada para esse lead, esperando para sair.", "item_id": aberto["id"]}
    if aberto and not substituir:
        return {"resultado": "ja_tem_rascunho", "motivo": "Já existe um rascunho para esse lead na fila.", "item_id": aberto["id"]}
    ja_conversa = canal == "whatsapp" and _chave_do_telefone(lead.get("phone")) in await contatos_ja_abordados(uid)
    # sempre um item novo: o antigo pode levar seguimentos e prévia de outro texto
    item = {
        "id": f"f_{lid}_e{uuid.uuid4().hex[:8]}", "lead_id": lid, "nome": lead.get("company") or lead.get("name") or lid, "canal": canal,
        "assunto": "", "texto": corpo, "link": link_do_canal(canal, lead, corpo), "gancho": f"Escrita por: {origem}"[:240] if origem else "",
        "previa": "", "previa_url": "", "seguimentos": [], "momento": "", "ramo": str(lead.get("niche") or lead.get("role") or "")[:80],
        "nota": lead.get("rating"), "avaliacoes": lead.get("rating_count"),
        "contato": {"email": lead.get("email") or "", "phone": lead.get("phone") or "", "instagram": _instagram(lead), "linkedin": _linkedin(lead)},
        "status": "rascunho", "criado": agora(),
    }
    if antes or ja_conversa:
        # tipo "seguimento": não leva o card da promoção nem conta como primeira abordagem
        item.update({"retorno": True, "tipo": "seguimento", "ja_contatado": {k: (antes or {}).get(k) or d for k, d in (("quando", ""), ("como", canal), ("respondeu", False))}})
    await _gravar(uid, item)
    if aberto:
        aberto.update({"status": "pulado", "motivo": "trocada por um texto novo da Equipe de IA"})
        await _gravar(uid, aberto)
    return {"resultado": "atualizado" if aberto else "criado", "motivo": "", "item_id": item["id"]}


async def reconciliar(uid: str, forcar: bool = False) -> Dict[str, Any]:
    """Tira da fila (e do "Novo Lead") quem já foi abordado: o que estava para sair vira "pulado" e o card vai para "Contato Enviado".

    Sem isto, uma mensagem enviada por fora ficava registrada só em Conversas, e a mesma pessoa recebia outra abordagem."""
    agora_t = time.monotonic()
    if not forcar and agora_t - _ULTIMA_RECONCILIACAO.get(uid, float("-inf")) < RECONCILIAR_A_CADA_S:
        return {"pulados": 0, "movidos": 0, "ja_contatados": sorted((_CHAVES.get(uid) or {}).keys()), "pulou": True}
    _ULTIMA_RECONCILIACAO[uid] = agora_t
    ja = await contatos_ja_abordados(uid)
    _CHAVES[uid] = ja
    pulados = movidos = 0
    if not ja:
        return {"pulados": 0, "movidos": 0, "ja_contatados": []}
    try:
        for item in await listar(uid):
            if item.get("canal") == "whatsapp" and item.get("status") in ("rascunho", "pendente", "aguardando_limite", "falhou") \
                    and _chave_do_telefone((item.get("contato") or {}).get("phone")) in ja and not await _retorno_ainda_vale(uid, item):
                item.update({"status": "pulado", "motivo": "já havia conversa com este número: o robô conduz o resto"})
                await _gravar(uid, item)
                pulados += 1
    except Exception as exc:
        print(f"Fila: nao limpou a fila: {type(exc).__name__}: {exc}")
    try:
        for it in await pipeline_store.listar(uid):
            lead = it.get("lead") or {}
            if (it.get("etapa") or "Novo Lead") == "Novo Lead" and it.get("origem") != "busca" \
                    and _chave_do_telefone(lead.get("phone")) in ja:
                if await pipeline_store.mover(uid, it["id"], "Contato Enviado", motivo="já havia mensagem para este número (conversa ou WhatsApp)", por="robô", sozinho=True):
                    movidos += 1
    except Exception as exc:
        print(f"Fila: nao atualizou o pipeline: {type(exc).__name__}: {exc}")
    return {"pulados": pulados, "movidos": movidos, "ja_contatados": sorted(ja.keys())}


_CHAVES: Dict[str, Dict[str, str]] = {}


SEGUIMENTO_DIAS_UTEIS = (2, 5)   # o 1o seguimento 2 dias uteis depois do envio; o 2o, 5 dias uteis depois


def dias_uteis_depois(base: datetime, n: int) -> datetime:
    """n dias uteis (segunda a sexta) depois de `base`."""
    atual = base
    while n > 0:
        atual += timedelta(days=1)
        if atual.weekday() < 5:
            n -= 1
    return atual


def agendar_seguimentos(item: Dict[str, Any], base: Optional[datetime] = None) -> None:
    """Depois de enviada a abordagem de WhatsApp, agenda os 2 seguimentos escritos junto com ela (se houver)."""
    if item.get("canal") != "whatsapp" or item.get("tipo") == "seguimento" or item.get("agenda_seguimentos"):
        return
    base = base or datetime.now(timezone.utc)
    agenda = []
    for n, (dias, seg) in enumerate(zip(SEGUIMENTO_DIAS_UTEIS, item.get("seguimentos") or []), start=1):
        texto = str((seg or {}).get("texto") or "").strip()
        if texto:
            agenda.append({"n": n, "ate": dias_uteis_depois(base, dias).isoformat(), "texto": texto[:1200], "estado": "agendado"})
    if agenda:
        item["agenda_seguimentos"] = agenda


async def promover_seguimentos(uid: str, agora: Optional[datetime] = None) -> int:
    """Seguimentos que venceram viram itens da fila (e saem no ritmo seguro dos disparos), a menos que a pessoa ja tenha respondido.

    Quem respondeu, ou pediu para sair, nunca recebe seguimento: o robo atende a conversa.
    """
    agora = agora or datetime.now(timezone.utc)
    promovidos = 0
    for item in await listar(uid):
        agenda = item.get("agenda_seguimentos") or []
        if not agenda or item.get("canal") != "whatsapp" or not any(a.get("estado") == "agendado" for a in agenda):
            continue
        telefone = re.sub(r"\D", "", (item.get("contato") or {}).get("phone", ""))
        conversa = await robo_store.obter_conversa(uid, robo_store.id_da_conversa("whatsapp", telefone)) if telefone else None
        respondeu = bool(conversa) and (conversa.get("optout") or any(m.get("de") == "contato" for m in conversa.get("mensagens") or []))
        mudou = False
        for a in agenda:
            if a.get("estado") != "agendado":
                continue
            if respondeu:
                a["estado"], mudou = "cancelado", True
                continue
            quando = datetime.fromisoformat(a["ate"])
            anterior_ok = all(b.get("estado") != "agendado" for b in agenda if b.get("n", 0) < a.get("n", 0))
            if quando <= agora and anterior_ok:
                contato = item.get("contato") or {}
                await _gravar(uid, {
                    "id": f"{item['id']}_s{a['n']}", "lead_id": item.get("lead_id", ""), "nome": item.get("nome", ""), "canal": "whatsapp",
                    "assunto": "", "texto": a["texto"], "link": link_do_canal("whatsapp", {"phone": contato.get("phone", "")}, a["texto"]),
                    "gancho": f"seguimento {a['n']}", "previa": item.get("previa", ""), "previa_url": item.get("previa_url", ""),
                    "seguimentos": [], "tipo": "seguimento", "seguimento_de": item["id"], "contato": contato,
                    "ramo": item.get("ramo", ""), "nota": item.get("nota"), "avaliacoes": item.get("avaliacoes"),
                    "status": "pendente", "criado": agora_iso(),
                })
                a["estado"], mudou = "na_fila", True
                promovidos += 1
        if mudou:
            await _gravar(uid, item)
    return promovidos


ROTULO_DO_PASSO = {1: "1º seguimento", 2: "Contato final"}


async def regua(uid: str, agora: Optional[datetime] = None) -> Dict[str, Any]:
    """Os leads que já receberam a abordagem e estão na régua de seguimentos: em que passo cada um está e quando sai o próximo.

    Só leitura. Mostra o que o robô faz sozinho: abordagem enviada, 1º seguimento (2 dias úteis), contato final (5 dias úteis),
    e o que cancelou a régua (a pessoa respondeu ou pediu para sair: aí o robô conduz a conversa)."""
    agora = agora or datetime.now(timezone.utc)
    itens = await listar(uid)
    por_id = {i.get("id"): i for i in itens}
    conversas: Dict[str, Dict[str, Any]] = {}
    try:
        for c in await robo_store.listar_conversas(uid):
            if c.get("canal") == "whatsapp":
                conversas[_chave_do_telefone(c.get("contato"))] = c
    except Exception as exc:
        print(f"Regua: nao leu as conversas: {type(exc).__name__}: {exc}")
    etapas: Dict[str, str] = {}
    try:
        etapas = {p.get("id"): (p.get("etapa") or "Novo Lead") for p in await pipeline_store.listar(uid)}
    except Exception as exc:
        print(f"Regua: nao leu o pipeline: {type(exc).__name__}: {exc}")

    linhas: List[Dict[str, Any]] = []
    for item in itens:
        agenda = item.get("agenda_seguimentos") or []
        if not agenda or item.get("canal") != "whatsapp" or item.get("tipo") == "seguimento" or item.get("status") != "enviado":
            continue
        conv = conversas.get(_chave_do_telefone((item.get("contato") or {}).get("phone")))
        respondeu = bool(conv and (conv.get("contatos") or 0) > 0)
        optout = bool(conv and conv.get("optout"))
        passos = [{"n": 0, "rotulo": "Abordagem", "estado": "enviado", "quando": item.get("enviado_em", "")}]
        proxima = ""
        for a in sorted(agenda, key=lambda x: int(x.get("n") or 0)):
            n = int(a.get("n") or 0)
            enviado = por_id.get(f"{item['id']}_s{n}") or {}
            estado = str(a.get("estado") or "agendado")
            if estado == "na_fila" and enviado.get("status") == "enviado":
                estado = "enviado"
            elif estado == "na_fila" and enviado.get("status") in ("pulado", "falhou"):
                estado = "cancelado" if enviado.get("status") == "pulado" else "falhou"
            quando = enviado.get("enviado_em") if estado == "enviado" else a.get("ate", "")
            passos.append({"n": n, "rotulo": ROTULO_DO_PASSO.get(n, f"Seguimento {n}"), "estado": estado, "quando": quando or "", "texto": a.get("texto", "")})
            if estado in ("agendado", "na_fila") and not proxima:
                proxima = a.get("ate", "")
        abertos = [p for p in passos[1:] if p["estado"] in ("agendado", "na_fila")]
        if optout:
            situacao, fase = "optout", "Pediu para não receber: régua encerrada"
        elif respondeu:
            situacao, fase = "respondeu", "Respondeu: o robô conduz a conversa"
        elif abertos:
            proximo = abertos[0]
            situacao = "na_regua"
            fase = f"{'Na fila para sair' if proximo['estado'] == 'na_fila' else 'Aguardando'}: {proximo['rotulo'].lower()}"
        elif any(p["estado"] == "cancelado" for p in passos[1:]):
            situacao, fase = "cancelada", "Régua cancelada"
        else:
            situacao, fase = "concluida", "Régua concluída: aguardando uma resposta tardia"
        linhas.append({
            "lead_id": item.get("lead_id", ""), "nome": item.get("nome", ""), "telefone": (item.get("contato") or {}).get("phone", ""),
            "enviado_em": item.get("enviado_em", ""), "etapa": etapas.get(item.get("lead_id", ""), ""),
            "situacao": situacao, "fase": fase, "proxima": proxima, "passos": passos,
        })

    ordem = {"na_regua": 0, "concluida": 1, "respondeu": 2, "cancelada": 3, "optout": 4}
    linhas.sort(key=lambda r: (ordem.get(r["situacao"], 9), r["proxima"] or "9999", r["nome"]))
    hoje = agora.strftime("%Y-%m-%d")
    resumo = {
        "na_regua": sum(1 for r in linhas if r["situacao"] == "na_regua"),
        "saem_hoje": sum(1 for r in linhas if r["situacao"] == "na_regua" and (r["proxima"] or "9999")[:10] <= hoje),
        "contato_final": sum(1 for r in linhas if r["situacao"] == "na_regua" and any(p["n"] == 2 and p["estado"] in ("agendado", "na_fila") for p in r["passos"])
                             and all(p["estado"] == "enviado" for p in r["passos"] if p["n"] == 1)),
        "concluidas": sum(1 for r in linhas if r["situacao"] == "concluida"),
        "responderam": sum(1 for r in linhas if r["situacao"] == "respondeu"),
        "total": len(linhas),
    }
    return {"leads": linhas[:300], "resumo": resumo, "dias_uteis": list(SEGUIMENTO_DIAS_UTEIS)}


CARENCIA_DA_REGUA_S = 3 * 24 * 3600   # depois do último seguimento enviado, espera 3 dias por uma resposta tardia antes de o lead sair


async def cancelar_do_lead(uid: str, lead_id: str, motivo: str = "lead excluído") -> int:
    """O lead foi excluído: nada mais sai para ele (mensagens na fila, rascunhos e seguimentos ainda agendados). Devolve quantos itens mudaram."""
    n = 0
    for item in await listar(uid):
        if item.get("lead_id") != lead_id:
            continue
        mudou = False
        if item.get("status") in ("rascunho", "pendente", "aguardando_limite", "falhou"):
            item["status"], item["motivo"], mudou = "pulado", motivo, True
        for a in item.get("agenda_seguimentos") or []:
            if a.get("estado") == "agendado":
                a["estado"], mudou = "cancelado", True
        if mudou:
            await _gravar(uid, item)
            n += 1
    return n


def _quando(valor: Any) -> Optional[datetime]:
    try:
        d = datetime.fromisoformat(str(valor))
    except (TypeError, ValueError):
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


async def encerrar_reguas_concluidas(uid: str, agora: Optional[datetime] = None) -> List[str]:
    """Depois da abordagem e dos dois seguimentos, sem nenhuma resposta, o lead não precisa mais ficar: ele sai de Meus Leads e do pipeline.

    Só sai quem (1) teve TODOS os seguimentos enviados, o último há mais de 3 dias, (2) nunca escreveu de volta e (3) ainda está em "Novo Lead"
    ou "Contato Enviado" (quem a pessoa moveu para frente fica). Devolve os ids que saíram."""
    agora = agora or datetime.now(timezone.utc)
    itens = await listar(uid)
    por_id = {i.get("id"): i for i in itens}
    saidos: List[str] = []
    for item in itens:
        agenda = item.get("agenda_seguimentos") or []
        if not agenda or item.get("canal") != "whatsapp" or item.get("tipo") == "seguimento" or not item.get("lead_id"):
            continue
        if any(a.get("estado") != "na_fila" for a in agenda):
            continue   # ainda há seguimento agendado, ou algum foi cancelado (a pessoa respondeu)
        ultimo = por_id.get(f"{item['id']}_s{max(int(a.get('n') or 0) for a in agenda)}")
        enviado = _quando((ultimo or {}).get("enviado_em"))
        if not ultimo or ultimo.get("status") != "enviado" or not enviado or (agora - enviado).total_seconds() < CARENCIA_DA_REGUA_S:
            continue
        telefone = re.sub(r"\D", "", (item.get("contato") or {}).get("phone", ""))
        conversa = await robo_store.obter_conversa(uid, robo_store.id_da_conversa("whatsapp", telefone)) if telefone else None
        if conversa and any(m.get("de") == "contato" for m in conversa.get("mensagens") or []):
            continue   # respondeu: o robô atende, o lead fica
        pi = await pipeline_store.obter(uid, item["lead_id"])
        if not pi or pi.get("encerrado") or pi.get("etapa") not in ("Novo Lead", "Contato Enviado"):
            continue
        await pipeline_store.encerrar(uid, item["lead_id"], "régua de abordagens concluída sem resposta")
        saidos.append(item["lead_id"])
    return saidos


LIMIAR_DE_SEMELHANCA = 0.35   # trechos de 3 palavras em comum: acima disso a mensagem parece copia da outra


def _trigramas(texto: str) -> set:
    palavras = re.findall(r"\w+", (texto or "").lower())
    return {" ".join(palavras[i:i + 3]) for i in range(max(0, len(palavras) - 2))}


def semelhanca(a: str, b: str) -> float:
    """Quanto da menor mensagem aparece na outra (trechos de 3 palavras). 0 = diferentes, 1 = iguais."""
    ta, tb = _trigramas(a), _trigramas(b)
    return len(ta & tb) / max(1, min(len(ta), len(tb)))


_FAZ = re.compile(r"\b(ajudo|ajudamos|trabalho|cuido|crio|criamos|monto|faco|fazemos)\b")


def assinatura_da_abertura(texto: str) -> str:
    """Como a mensagem se apresenta, sem cumprimento nem nome: as 5 palavras a partir de "ajudo negócios locais a...".
    Duas mensagens com a mesma assinatura têm a mesma cara, mesmo com nomes e números diferentes."""
    import unicodedata

    t = unicodedata.normalize("NFD", (texto or "").lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    t = re.sub(r"[^a-z0-9 ]+", " ", t)
    m = _FAZ.search(t)
    palavras = (t[m.start():] if m else re.sub(r"^\s*(boa tarde|bom dia|boa noite|oi|ola)\b", "", t)).split()
    return " ".join(palavras[:5])


def _apresentacao(texto: str) -> str:
    """O trecho em que a mensagem diz o que faz ("ajudo negócios locais a serem encontrados..."), com 8 palavras."""
    m = re.search(r"\b(ajudo|ajudamos|trabalho|cuido|crio|criamos|faço|faco|fazemos)\b", (texto or "").lower())
    return " ".join((texto or "")[m.start():].split()[:8]) if m else ""


def _fechamento(texto: str) -> str:
    """Como a mensagem TERMINA (a pergunta final), em 6 palavras sem acento: duas mensagens que fecham igual têm a mesma cara de disparo."""
    import unicodedata

    t = unicodedata.normalize("NFD", (texto or "").lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    frases = [f for f in re.split(r"[.!?\n]+", t) if re.sub(r"[^a-z]", "", f)]
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", frases[-1]).split()[:6]) if frases else ""


def _abertura(texto: str, palavras: int = 9) -> str:
    return " ".join((texto or "").split()[:palavras])


async def _chamar_gerar(gerar, lead: Dict[str, Any], canal: str, evitar: List[str], variacao: int):
    """Chama o gerador com as aberturas a evitar, se ele aceitar (os geradores de teste antigos so recebem lead e canal)."""
    import inspect
    parametros = inspect.signature(gerar).parameters
    if "evitar" in parametros or any(p.kind == inspect.Parameter.VAR_KEYWORD for p in parametros.values()):
        return await gerar(lead, canal, evitar=evitar, variacao=variacao)
    return await gerar(lead, canal)


async def _diferenciar(gerar, lead: Dict[str, Any], canal: str, pronto: Dict[str, Any], usados: List[str]) -> Dict[str, Any]:
    """Cada mensagem tem de ser diferente das outras do lote: se esta parece copia, pede de novo (ate 2 vezes) sem a mesma abertura."""
    for tentativa in (1,):  # uma nova chance basta: cada chamada a mais pesa no limite por minuto da IA gratuita
        corpo = (pronto.get("body") or "").strip()
        # parecida = texto parecido OU a mesma abertura (as 7 primeiras palavras): "Boa tarde! Eu sou da LeadSage, ajudo..." repetida em várias mensagens
        ini = _abertura(corpo, 7).lower()
        fech = _fechamento(corpo)
        parecida = [u for u in usados if semelhanca(corpo, u) >= LIMIAR_DE_SEMELHANCA or (ini and _abertura(u, 7).lower() == ini)
                    or assinatura_da_abertura(u) == assinatura_da_abertura(corpo) or (len(fech.split()) >= 4 and _fechamento(u) == fech)]
        if not corpo or not parecida:
            break
        try:
            # além das aberturas, diz qual frase de apresentação NÃO repetir ("ajudo negócios locais a serem encontrados...")
            evitar = ([_abertura(u) for u in parecida[:3]] + [f"a frase de apresentação '{_apresentacao(u)}'" for u in parecida[:2] if _apresentacao(u)]
                      + [f"a pergunta final que termina em '{_fechamento(u)}'" for u in parecida[:2] if _fechamento(u)])
            nova = await _chamar_gerar(gerar, lead, canal, evitar, tentativa)
        except Exception:
            break
        if nova and (nova.get("body") or "").strip():
            melhor_semelhanca = max((semelhanca(nova["body"], u) for u in usados), default=0) < max((semelhanca(corpo, u) for u in usados), default=0)
            assinatura_nova = all(assinatura_da_abertura(nova["body"]) != assinatura_da_abertura(u) for u in usados)
            if melhor_semelhanca or assinatura_nova:
                pronto = nova
    return pronto


async def preparar_lote(
    uid: str,
    leads: List[Dict[str, Any]],
    gerar: Gerar,
    enviar_email: EnviarEmail,
    pode_enviar: PodeEnviar,
    cobrar_email: Cobrar,
    pausa: float = 0.8,
    revisar: bool = False,
    orcamento_s: float = 0.0,
    reabordar: bool = False,
) -> Dict[str, Any]:
    """Prepara até LOTE_MAXIMO leads. Com `revisar`, nada sai: as mensagens ficam como rascunho para a pessoa conferir. Devolve o que aconteceu com cada um.

    `gerar`, `enviar_email` e `cobrar_email` entram de fora: assim o fluxo
    inteiro testa sem rede, sem SMTP e sem IA.
    """
    leads = leads[:LOTE_MAXIMO]
    # quem já tem conversa ou chat de WhatsApp sai antes de qualquer coisa: a fila só conhece o que ela mesma enviou
    ja = (await reconciliar(uid, forcar=True))["ja_contatados"] if not reabordar else []
    existentes = await listar(uid)
    restante = max(0, LIMITE_EMAIL_DIA - emails_enviados_hoje(existentes))
    saida: List[Dict[str, Any]] = []

    # 1) decide o canal e filtra quem não deve receber
    alvos: List[Tuple[Dict[str, Any], str]] = []
    historicos: Dict[str, Dict[str, Any]] = {}
    for lead in leads:
        lid = str(lead.get("id") or "")
        nome = lead.get("company") or lead.get("name") or lid
        if not lid:
            continue
        motivo = await _ja_contatado(uid, lid, existentes)
        if motivo:
            saida.append({"lead_id": lid, "nome": nome, "resultado": "ignorado", "motivo": motivo})
            continue
        canal = escolher_canal(lead)
        if not canal:
            saida.append({"lead_id": lid, "nome": nome, "resultado": "ignorado",
                          "motivo": "sem e-mail, telefone, Instagram nem LinkedIn"})
            continue
        antes = await historico_do_contato(uid, lead, canal, existentes)
        if antes and antes.get("optout"):
            saida.append({"lead_id": lid, "nome": nome, "resultado": "ignorado", "motivo": "pediu para não receber mensagens"})
            continue
        if ja and _chave_do_telefone(lead.get("phone")) in set(ja):
            saida.append({"lead_id": lid, "nome": nome, "resultado": "ignorado",
                          "motivo": "já há conversa com este número (Conversas ou WhatsApp): o robô conduz o resto"})
            continue
        if antes and not reabordar:
            # o robô conduz a régua e a conversa sozinho: quem já recebeu a abordagem sai da lista (nada sai duas vezes depois de uma
            # atualização ou de uma geração interrompida); só entra de novo se a pessoa mandar de propósito (reabordar)
            quando = str(antes.get("quando") or "")[:10]
            saida.append({"lead_id": lid, "nome": nome, "resultado": "ignorado",
                          "motivo": f"já recebeu a abordagem{f' em {quando}' if quando else ''}: o robô conduz o resto (seguimentos e conversa)"})
            continue
        if antes:
            historicos[lid] = antes
        alvos.append((lead, canal))

    # 2) escreve as mensagens, algumas por vez
    # três por vez: o portão da IA (ia_gate) reparte os pedidos entre os motores (Groq e Gemini juntos, um apoiando o outro) e respeita o
    # orçamento de cada modelo; o que passa do orçamento espera a vez em vez de virar 429
    sem = asyncio.Semaphore(3)
    inicio = time.monotonic()

    async def escrever(lead: Dict[str, Any], canal: str):
        async with sem:
            for tentativa in (1, 2):
                try:
                    quem = {**lead, "_retomada": historicos[str(lead.get("id"))]} if str(lead.get("id")) in historicos else lead
                    return await gerar(quem, canal)
                except Exception as exc:
                    # pico de demanda: espera um pouco e tenta de novo, se ainda houver tempo dentro dos 55 s da requisicao
                    if tentativa == 1 and re.search(r"alta demanda|fila da IA", str(exc)) and time.monotonic() - inicio < 25:
                        await asyncio.sleep(4)
                        continue
                    return exc

    tarefas = [asyncio.ensure_future(escrever(l, c)) for l, c in alvos]
    # com `orcamento_s` a requisição tem um limite de tempo: o que não terminou vira "fila da IA" (a tela tenta de novo), nunca um 504 para tudo
    _, sobrou = await asyncio.wait(tarefas, timeout=orcamento_s or None) if tarefas else (set(), set())
    for t in sobrou:
        t.cancel()
    from app.ai_client import AIIndisponivel

    textos = []
    for t in tarefas:
        if t.done() and not t.cancelled():
            textos.append(t.result())
        else:
            textos.append(AIIndisponivel("A fila da IA gratuita está cheia agora (muita gente gerando ao mesmo tempo). Tente de novo em 5 segundos.", espera_s=5))

    # 3) entrega cada uma no canal dela
    usados: List[str] = [i.get("texto", "") for i in existentes if i.get("canal") == "whatsapp"][:40]
    for (lead, canal), pronto in zip(alvos, textos):
        lid = str(lead["id"])
        nome = lead.get("company") or lead.get("name") or lid
        if isinstance(pronto, Exception):
            saida.append({"lead_id": lid, "nome": nome, "resultado": "falhou", "espera_s": int(getattr(pronto, "espera_s", 0) or 0),
                          "motivo": f"não foi possível escrever a mensagem: {str(pronto)[:160]}"})
            continue
        from app.ai_sdr import _SE_DIZ_ROBO
        dito = _SE_DIZ_ROBO.search(f"{pronto.get('subject') or ''} {pronto.get('body') or ''}")
        if dito:
            # a abordagem nunca se apresenta como assistente virtual/robô/IA (isso derruba o número): a mensagem não entra na fila
            saida.append({"lead_id": lid, "nome": nome, "resultado": "falhou", "espera_s": 3,
                          "motivo": f"a mensagem se apresentava como \"{dito.group(0)}\": gere de novo"})
            continue
        if canal == "whatsapp" and not (orcamento_s and time.monotonic() - inicio > orcamento_s * 0.55):
            pronto = await _diferenciar(gerar, lead, canal, pronto, usados)
            usados.append((pronto.get("body") or "").strip())

        assunto = (pronto.get("subject") or "").strip()
        corpo = (pronto.get("body") or "").strip()
        if not corpo:
            saida.append({"lead_id": lid, "nome": nome, "resultado": "falhou", "motivo": "a IA devolveu uma mensagem vazia"})
            continue
        if canal == "email":
            corpo = sem_rodape_de_saida(corpo)

        # mensagem nova para quem ja recebeu nao apaga o registro do que foi enviado: ganha um id proprio
        novo_id = f"f_{lid}"
        if any(i.get("id") == novo_id and i.get("status") in ("enviado", "enviando") for i in existentes):
            novo_id = f"f_{lid}_r{sum(1 for i in existentes if str(i.get('id', '')).startswith(f'f_{lid}_r')) + 1}"
        item = {
            "id": novo_id,
            "lead_id": lid,
            "nome": nome,
            "canal": canal,
            "assunto": assunto,
            "texto": corpo,
            "link": link_do_canal(canal, lead, corpo),
            "gancho": (pronto.get("hook") or "")[:240],
            "previa": pronto.get("previa") or "",
            "previa_url": pronto.get("previa_url") or "",
            "seguimentos": pronto.get("follow_ups") or [],
            "momento": pronto.get("momento") or "",       # em que momento esta abordagem fala de valor (para comparar o que funciona)
            "ramo": str(lead.get("niche") or lead.get("role") or "")[:80],
            "nota": lead.get("rating"), "avaliacoes": lead.get("rating_count"),
            "contato": {"email": lead.get("email") or "", "phone": lead.get("phone") or "",
                        "instagram": _instagram(lead), "linkedin": _linkedin(lead)},
            "status": "pendente",
            "criado": agora(),
        }
        if lid in historicos:
            # a pessoa decide: nada sai sozinho para quem ja recebeu mensagem
            item["ja_contatado"] = {k: historicos[lid][k] for k in ("quando", "como", "respondeu")}
        # garante que o servidor conhece o lead (o robô reconhece quem responde por ele)
        try:
            if not await pipeline_store.excluido_em(uid, lid):          # lead que a pessoa excluiu não volta sozinho
                await pipeline_store.registrar(uid, {**lead, "id": lid})
        except Exception as exc:
            print(f"Fila: não registrou no pipeline: {exc}")

        if revisar or lid in historicos:
            item["status"] = "rascunho"
            await _gravar(uid, item)
            saida.append({"lead_id": lid, "nome": nome, "canal": canal, "resultado": "para revisar", "motivo": ""})
            continue

        if canal == "email":
            if restante <= 0:
                item["status"] = "aguardando_limite"
                item["motivo"] = f"limite de {LIMITE_EMAIL_DIA} e-mails por dia atingido; envie amanhã"
            elif not await pode_enviar():
                item["status"] = "aguardando_limite"
                item["motivo"] = "créditos insuficientes para enviar o e-mail"
            else:
                try:
                    await enviar_email(lead, assunto or "Contato", corpo)
                    await cobrar_email()
                    item["status"] = "enviado"
                    item["enviado_em"] = agora()
                    item["enviado_por"] = "robô"
                    restante -= 1
                    await pipeline_store.mover(uid, lid, "Contato Enviado", motivo="e-mail enviado pelo robô", por="robô")
                    await asyncio.sleep(pausa)
                except Exception as exc:
                    item["status"] = "falhou"
                    item["motivo"] = str(exc)[:200]
        await _gravar(uid, item)
        saida.append({
            "lead_id": lid, "nome": nome, "canal": canal,
            "resultado": {"enviado": "enviado", "pendente": "na fila", "aguardando_limite": "aguardando",
                          "falhou": "falhou"}[item["status"]],
            "motivo": item.get("motivo", ""),
        })

    return {"resultados": saida, "resumo": resumo(await listar(uid))}


# --------------------------------------------------------- ações da pessoa

async def marcar_enviado(uid: str, item_id: str) -> Optional[Dict[str, Any]]:
    item = await obter(uid, item_id)
    if item is None:
        return None
    if item.get("status") != "enviado":
        item["status"] = "enviado"
        item["enviado_em"] = agora()
        item["enviado_por"] = "voce"
        agendar_seguimentos(item)
        await _gravar(uid, item)
        await pipeline_store.mover(uid, item["lead_id"], "Contato Enviado",
                                   motivo=f"mensagem enviada por você ({ROTULO_CANAL.get(item['canal'], item['canal'])})", por="voce",
                                   sozinho=True)      # só avança: retorno para quem está em "Proposta" não volta o card
    return item


async def pular(uid: str, item_id: str) -> Optional[Dict[str, Any]]:
    item = await obter(uid, item_id)
    if item is None:
        return None
    if item.get("status") in ("pendente", "aguardando_limite", "falhou"):
        item["status"] = "pulado"
        await _gravar(uid, item)
    return item


async def enviar_aguardando(uid: str, enviar_email: EnviarEmail, pode_enviar: PodeEnviar, cobrar_email: Cobrar, pausa: float = 0.8) -> Dict[str, Any]:
    """Manda os e-mails que ficaram esperando o limite do dia ou os créditos."""
    itens = await listar(uid)
    restante = max(0, LIMITE_EMAIL_DIA - emails_enviados_hoje(itens))
    enviados = 0
    for item in [i for i in itens if i.get("canal") == "email" and i.get("status") == "aguardando_limite"]:
        if restante <= 0:
            break
        if not await pode_enviar():
            item["motivo"] = "créditos insuficientes para enviar o e-mail"
            await _gravar(uid, item)
            break
        lead = {"id": item["lead_id"], "name": item["nome"], "email": (item.get("contato") or {}).get("email", "")}
        try:
            await enviar_email(lead, item.get("assunto") or "Contato", item["texto"])
            await cobrar_email()
        except Exception as exc:
            item["status"] = "falhou"
            item["motivo"] = str(exc)[:200]
            await _gravar(uid, item)
            continue
        item["status"] = "enviado"
        item["enviado_em"] = agora()
        item["enviado_por"] = "robô"
        item["motivo"] = ""
        await _gravar(uid, item)
        await pipeline_store.mover(uid, item["lead_id"], "Contato Enviado", motivo="e-mail enviado pelo robô", por="robô")
        restante -= 1
        enviados += 1
        await asyncio.sleep(pausa)
    return {"enviados": enviados, "resumo": resumo(await listar(uid))}


# ------------------------------------------------------------- revisar antes de enviar

async def editar(uid: str, item_id: str, texto: Optional[str] = None, assunto: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Corrige a mensagem (ou o assunto) de um item que ainda nao saiu. None se nao existe ou ja saiu."""
    item = await obter(uid, item_id)
    if not item or item.get("status") not in EDITAVEIS:
        return None
    if texto is not None:
        novo = texto.strip()
        if not novo:
            raise ValueError("A mensagem não pode ficar vazia.")
        if item.get("canal") == "email":
            novo = sem_rodape_de_saida(novo)
        novo = novo[:4000]
        contato = item.get("contato") or {}
        lead = {"phone": contato.get("phone", ""), "instagram": contato.get("instagram", ""),
                "socials": {"instagram": contato.get("instagram", ""), "linkedin": contato.get("linkedin", "")}}
        item["texto"] = novo
        item["link"] = link_do_canal(item.get("canal", ""), lead, novo)  # o link do WhatsApp leva o texto
    if assunto is not None:
        item["assunto"] = assunto.strip()[:200]
    item["editado"] = True
    await _gravar(uid, item)
    return item


async def descartar(uid: str, ids: List[str]) -> int:
    """Tira da fila (sem enviar) as mensagens escolhidas. Devolve quantas."""
    n = 0
    for iid in ids[:100]:
        item = await obter(uid, iid)
        if item and item.get("status") in EDITAVEIS:
            item["status"] = "pulado"
            item["motivo"] = "descartada na revisão"
            await _gravar(uid, item)
            n += 1
    return n


async def descartar_todos(uid: str) -> int:
    """Esvazia a fila: tudo que ainda nao saiu (rascunho, pendente, esperando limite, com falha). Nao mexe no que esta saindo agora."""
    n = 0
    for item in await listar(uid):
        if item.get("status") in EDITAVEIS:
            item["status"] = "pulado"
            item["motivo"] = "fila descartada pelo usuário"
            await _gravar(uid, item)
            n += 1
    return n


async def aprovar(uid: str, ids: List[str], enviar_email: EnviarEmail, pode_enviar: PodeEnviar,
                  cobrar_email: Cobrar, pausa: float = 0.8, confirmar_reenvio: bool = False) -> Dict[str, Any]:
    """Libera para sair as mensagens revisadas.

    WhatsApp vai para a fila de saida (o Conector envia com intervalo e limite do dia); e-mail sai agora, dentro
    do limite diario e dos creditos; Instagram e LinkedIn ficam prontos para a pessoa abrir.
    """
    todos = await listar(uid)
    por_id = {i["id"]: i for i in todos}
    restante = max(0, LIMITE_EMAIL_DIA - emails_enviados_hoje(todos))
    saida: List[Dict[str, Any]] = []
    for iid in ids[:60]:
        item = por_id.get(iid)
        if not item or item.get("status") != "rascunho":
            continue
        nome, lid = item.get("nome", ""), item.get("lead_id", "")
        if item.get("ja_contatado") and not confirmar_reenvio:
            saida.append({"lead_id": lid, "nome": nome, "canal": item.get("canal"), "resultado": "ignorado",
                          "motivo": "este contato já recebeu mensagem antes: confirme o reenvio para enviar de novo"})
            continue
        if item.get("canal") != "email":
            item["status"] = "pendente"
            item["motivo"] = ""
            await _gravar(uid, item)
            saida.append({"lead_id": lid, "nome": nome, "canal": item["canal"], "resultado": "na fila", "motivo": ""})
            continue
        if restante <= 0:
            item["status"], item["motivo"] = "aguardando_limite", f"limite de {LIMITE_EMAIL_DIA} e-mails por dia atingido; envie amanhã"
        elif not await pode_enviar():
            item["status"], item["motivo"] = "aguardando_limite", "créditos insuficientes para enviar o e-mail"
        else:
            lead = {"id": lid, "name": nome, "email": (item.get("contato") or {}).get("email", "")}
            try:
                await enviar_email(lead, item.get("assunto") or "Contato", item["texto"])
                await cobrar_email()
                item.update({"status": "enviado", "enviado_em": agora(), "enviado_por": "robô", "motivo": ""})
                restante -= 1
                await pipeline_store.mover(uid, lid, "Contato Enviado", motivo="e-mail enviado pelo robô", por="robô")
                await asyncio.sleep(pausa)
            except Exception as exc:
                item["status"], item["motivo"] = "falhou", str(exc)[:200]
        await _gravar(uid, item)
        saida.append({"lead_id": lid, "nome": nome, "canal": "email",
                      "resultado": {"enviado": "enviado", "aguardando_limite": "aguardando", "falhou": "falhou"}[item["status"]],
                      "motivo": item.get("motivo", "")})
    return {"resultados": saida, "resumo": resumo(await listar(uid))}
