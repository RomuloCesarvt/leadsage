"""Retrospectiva do ano: o que CADA usuário fez no LeadSage, contado só com o que já está guardado na conta dele.

Nada é estimado: o que não tem registro não aparece. Conversas guardam as últimas 200 mensagens, então numa conversa enorme o total
fica para menos, nunca para mais. O ano é o do horário de Brasília.
"""
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app import desempenho, pipeline_store

BRASILIA = timezone(timedelta(hours=-3))
VALE_POR = timedelta(hours=6)            # ler todas as conversas pesa: o resultado fica guardado por algumas horas
VERSAO = 3                               # mudou a conta? sobe aqui e o resultado guardado é refeito
MINIMO_PARA_HABITO = 10                  # com menos respostas que isto, "o melhor horário" seria acaso
JA_ABORDADO = ("Contato Enviado", "Respondeu", "Qualificado", "Reunião", "Proposta", "Fechado", "Perdido")
JA_RESPONDEU = ("Respondeu", "Qualificado", "Reunião", "Proposta", "Fechado")
JA_REUNIU = ("Reunião", "Proposta", "Fechado", "Perdido")     # onde um card pode estar depois de uma reunião de verdade
DIAS = ("segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo")


def ano_da_vez(agora: Optional[datetime] = None) -> int:
    """Em janeiro ainda é a retrospectiva do ano que acabou; no resto do tempo, a do ano corrente."""
    d = (agora or datetime.now(timezone.utc)).astimezone(BRASILIA)
    return d.year - 1 if d.month == 1 else d.year


def _quando(iso: Any) -> Optional[datetime]:
    try:
        d = datetime.fromisoformat(str(iso or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).astimezone(BRASILIA)


def _texto(t: Any) -> str:
    return re.sub(r"\s+", " ", str(t or "")).strip().lower()[:200]


def _cidade(nome: Any) -> str:
    """"Botucatu, SP, Brazil" vira "Botucatu, SP"."""
    return re.sub(r"\s*[,-]\s*(?:brazil|brasil)\s*$", "", str(nome or "").strip(), flags=re.I)


def _mais_comum(contagem: Counter, nomes: Dict[str, Counter]) -> str:
    return nomes[contagem.most_common(1)[0][0]].most_common(1)[0][0] if contagem else ""


def _ranking(contagem: Counter, nomes: Dict[str, Counter]) -> List[Dict[str, Any]]:
    return [{"nome": nomes[k].most_common(1)[0][0], "total": n} for k, n in contagem.most_common(5)]


def _titulo(r: Dict[str, Any]) -> Dict[str, str]:
    """O "título" do ano, pelo que a pessoa mais fez de verdade."""
    if r["vendas"] >= 5:
        return {"nome": "Máquina de fechar negócio", "motivo": f"{r['vendas']} negócios fechados no ano"}
    if r["reunioes"] >= 5:
        return {"nome": "Agenda cheia", "motivo": f"{r['reunioes']} reuniões marcadas no ano"}
    if r["conversas"] >= 30:
        return {"nome": "Craque da conversa", "motivo": f"{r['conversas']} conversas atendidas no ano"}
    if r["sites"] >= 10:
        return {"nome": "Fábrica de sites", "motivo": f"{r['sites']} sites criados no ano"}
    if r["leads"] >= 200:
        return {"nome": "Caça-oportunidades", "motivo": f"{r['leads']} negócios encontrados no ano"}
    return {"nome": "Só o começo", "motivo": "O primeiro passo já foi dado"}


def calcular(ano: int, buscas: List[Dict[str, Any]], itens: List[Dict[str, Any]], fila: List[Dict[str, Any]], conversas: List[Dict[str, Any]],
             sites: List[Dict[str, Any]], aberturas: List[Dict[str, Any]], visitas: List[Dict[str, Any]]) -> Dict[str, Any]:
    dias, dia_da_semana, hora = set(), Counter(), Counter()
    meses = {"leads": [0] * 12, "mensagens": [0] * 12}

    def do_ano(iso: Any) -> Optional[datetime]:
        d = _quando(iso)
        if d is None or d.year != ano:
            return None
        dias.add(d.date())
        return d

    # buscas. A mesma busca repetida traz os mesmos negócios: por ramo e cidade vale a maior, não a soma
    n_buscas = leads = 0
    maior_busca: Dict[Any, int] = {}
    ramos, cidades = Counter(), Counter()
    nomes_r: Dict[str, Counter] = {}
    nomes_c: Dict[str, Counter] = {}
    for b in buscas:
        d = do_ano(b.get("timestamp"))
        if d is None:
            continue
        par = (desempenho.chave_do_segmento(str(b.get("niche") or "")), desempenho.chave_do_segmento(_cidade(b.get("location"))))
        total = max(0, int(b.get("total_leads") or 0) - maior_busca.get(par, 0))        # só o que esta busca trouxe a mais
        maior_busca[par] = maior_busca.get(par, 0) + total
        n_buscas, leads = n_buscas + 1, leads + total
        meses["leads"][d.month - 1] += total
        for bruto, conta, nomes in ((b.get("niche"), ramos, nomes_r), (_cidade(b.get("location")), cidades, nomes_c)):
            nome = str(bruto or "").strip()
            if nome:
                chave = desempenho.chave_do_segmento(nome)
                conta[chave] += total
                nomes.setdefault(chave, Counter())[nome] += 1

    # abordagens da fila: quem não respondeu só existe aqui, porque a conversa nasce na resposta
    abordados, ja_contadas, enviadas = set(), set(), 0
    lead_do_fone: Dict[str, str] = {}      # a conversa pode vir sem o lead ligado: o telefone resolve
    for f in fila:
        d = do_ano(f.get("enviado_em")) if f.get("status") == "enviado" else None
        if d is None:
            continue
        contato = f.get("contato")
        fone = pipeline_store.chave_do_telefone(contato.get("phone") if isinstance(contato, dict) else contato)
        abordados.add(str(f.get("lead_id") or fone or f.get("id")))
        if fone and f.get("lead_id"):
            lead_do_fone[fone] = str(f["lead_id"])
        ja_contadas.add((fone, _texto(f.get("texto"))))
        enviadas += 1
        meses["mensagens"][d.month - 1] += 1

    # pipeline. Vale a ETAPA em que o card está: muito card já entra pronto na etapa e não tem a mudança no histórico, e o que só
    # passou por "Reunião" e voltou não foi reunião
    com_reuniao, vendas = set(), 0
    responderam = set()
    conversa_do_lead = {str(c.get("lead_id")): c for c in conversas if c.get("lead_id")}

    def entrou(it: Dict[str, Any], etapa: str) -> Optional[datetime]:
        quando = [p.get("em") for p in it.get("historico") or [] if p.get("para") == etapa]
        return do_ano(quando[-1] if quando else it.get("criado") or it.get("atualizado"))

    for it in itens:
        if it.get("origem") == "busca":
            continue
        lid, etapa = str(it.get("id")), it.get("etapa") or "Novo Lead"
        passou = {p.get("para") for p in it.get("historico") or []}
        for p in it.get("historico") or []:
            do_ano(p.get("em"))
        chamado = etapa in JA_ABORDADO and (etapa != "Perdido" or "Contato Enviado" in passou or lid in conversa_do_lead)
        # "inbound": quem escreveu primeiro foi o cliente
        if chamado and not str(it.get("origem") or "").startswith("inbound") and entrou(it, "Contato Enviado"):
            abordados.add(lid)
        if etapa in JA_RESPONDEU and entrou(it, "Respondeu"):
            responderam.add(lid)
        combinou = it.get("reuniao_em") or ((conversa_do_lead.get(lid) or {}).get("sdr") or {}).get("reuniao")
        if (etapa == "Reunião" or (etapa in JA_REUNIU and (combinou or "Reunião" in passou))) and entrou(it, "Reunião"):
            com_reuniao.add(lid)
        if etapa == "Fechado" and entrou(it, "Fechado"):
            vendas += 1

    # conversas
    atendidas = recebidas = do_robo = fora = 0
    for c in conversas:
        if c.get("contato_robo") and c.get("classificado"):
            continue                       # do outro lado era outro robô ou propaganda
        if c.get("origem_chat") and not c.get("lead_id") and not c.get("robo_ativo"):
            continue                       # chat pessoal só aberto pela extensão: não é cliente
        fone = pipeline_store.chave_do_telefone(c.get("contato"))
        falou = atendeu = False
        for m in c.get("mensagens") or []:
            d = do_ano(m.get("em"))
            if d is None:
                continue
            if m.get("de") == "contato":
                falou, recebidas = True, recebidas + 1
                dia_da_semana[d.weekday()] += 1
                hora[d.hour] += 1
                fora += d.weekday() > 4 or not 8 <= d.hour < 18      # comercial: segunda a sexta, das 8h às 18h
            elif m.get("de") in ("robo", "voce"):
                atendeu = atendeu or falou
                if (fone, _texto(m.get("texto"))) in ja_contadas:
                    continue               # a abordagem da fila copiada para a conversa
                enviadas += 1
                do_robo += m["de"] == "robo" and m.get("origem") not in ("abordagem", "whatsapp")
            else:
                continue
            meses["mensagens"][d.month - 1] += 1
        if falou:
            responderam.add(str(c.get("lead_id") or lead_do_fone.get(fone) or fone))
        atendidas += atendeu

    # o site refeito para o mesmo cliente conta uma vez
    n_sites = len({str(s.get("lead_id") or s.get("id") or n) for n, s in enumerate(sites) if do_ano(s.get("created_at"))})
    abertas = vezes = 0
    for a in aberturas:
        # quem abriu a prévia foi o cliente: não conta como dia de trabalho da pessoa
        ini, fim = _quando(a.get("primeira")), _quando(a.get("ultima"))
        if ini and fim and ini.year == ano == fim.year:
            n = int(a.get("visitas") or 1)
        else:
            n = sum(1 for h in a.get("historico") or [] if (d := _quando(h)) and d.year == ano)
        abertas, vezes = abertas + bool(n), vezes + n
    servicos = sum(1 for v in visitas if v.get("status") == "realizada" and str(v.get("realizada_em") or "").startswith(f"{ano}-"))

    serie = "mensagens" if sum(meses["mensagens"]) else "leads"
    auge = max(range(12), key=lambda i: meses[serie][i])
    habito = recebidas >= MINIMO_PARA_HABITO
    r = {
        "ano": ano, "buscas": n_buscas, "leads": leads, "cidades": len(cidades), "ramo_top": _mais_comum(ramos, nomes_r), "cidade_top": _mais_comum(cidades, nomes_c),
        "top_ramos": _ranking(ramos, nomes_r), "top_cidades": _ranking(cidades, nomes_c),
        "abordados": len(abordados), "mensagens_enviadas": enviadas, "mensagens_recebidas": recebidas, "respostas_do_robo": do_robo,
        "responderam": len(responderam & abordados), "conversas": atendidas, "reunioes": len(com_reuniao), "vendas": vendas,
        "sites": n_sites, "previas_abertas": abertas, "aberturas": vezes, "servicos": servicos,
        "dias_ativos": len(dias), "melhor_dia": DIAS[dia_da_semana.most_common(1)[0][0]] if habito else "", "melhor_hora": hora.most_common(1)[0][0] if habito else None,
        "horas": [hora[h] for h in range(24)] if habito else [], "fora_do_horario": round(100 * fora / recebidas) if habito else None,
        "serie": serie, "meses": meses[serie], "mes_campeao": auge + 1 if sum(meses[serie]) else None,
    }
    r["vazia"] = not any(r[k] for k in ("leads", "mensagens_enviadas", "mensagens_recebidas", "abordados", "sites", "reunioes", "vendas", "servicos"))
    r["titulo"] = _titulo(r)
    return r


async def do_usuario(espaco: str, uid: str, ano: int) -> Dict[str, Any]:
    """`espaco`: a chave dos dados de trabalho do modo ativo. `uid`: a conta, dona dos sites. Os dois vêm do login, nunca do pedido."""
    from sqlalchemy import select

    from app import fila_envio, previa_abertura, robo_store, servico_local, sites_store
    from app.database import AsyncSessionLocal, DBSearchHistory

    chave = f"sistema:retrospectiva:{espaco}:{ano}"
    agora = datetime.now(timezone.utc)
    try:
        g = await robo_store._sql_get(chave)
        feito = _quando((g or {}).get("em"))
        if g and g.get("versao") == VERSAO and feito and agora - feito < VALE_POR:
            return g["dados"]
    except Exception as exc:
        print(f"Retrospectiva: sem o resultado guardado: {type(exc).__name__}")

    async with AsyncSessionLocal() as s:
        linhas = (await s.execute(select(DBSearchHistory.niche, DBSearchHistory.location, DBSearchHistory.total_leads, DBSearchHistory.timestamp)
                                  .where(DBSearchHistory.owner_uid == espaco))).all()
    buscas = [{"niche": n, "location": c, "total_leads": t, "timestamp": q} for n, c, t, q in linhas]
    empresa = espaco != uid                # o modo empresa não faz site nem prévia; os da agência não entram na conta dele
    dados = calcular(
        ano, buscas, await pipeline_store.listar(espaco), await fila_envio.listar(espaco), await robo_store.listar_conversas(espaco, com_mensagens=True),
        [] if empresa else await sites_store.list_sites(uid), [] if empresa else await previa_abertura.listar(uid), await servico_local.listar(espaco))
    try:
        await robo_store._sql_put(chave, espaco, "sistema", {"em": agora.isoformat(timespec="seconds"), "versao": VERSAO, "dados": dados})
    except Exception as exc:
        print(f"Retrospectiva: não guardou o resultado: {type(exc).__name__}")
    return dados
