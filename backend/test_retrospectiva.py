"""Retrospectiva do ano: números reais, sem contar em dobro e só da própria conta."""
from datetime import datetime, timezone

import pytest

from app import fila_envio, pipeline_store, retrospectiva, robo_store
from app.database import DBSearchHistory
from conftest import CURRENT_UID
from test_robo import rodar  # noqa: F401

D = "2026-05-12T14:00:00+00:00"          # terça, 11h em Brasília


def conta(**k):
    base = {n: [] for n in ("buscas", "itens", "fila", "conversas", "sites", "aberturas", "visitas")}
    return retrospectiva.calcular(2026, **{**base, **k})


def busca(n, em=D, ramo="Dentistas", cidade="Botucatu - SP"):
    return {"niche": ramo, "location": cidade, "total_leads": n, "timestamp": em}


def msg(de, texto="oi", em=D, **k):
    return {"de": de, "texto": texto, "em": em, **k}


def test_conta_vazia():
    r = conta()
    assert r["vazia"] and r["mes_campeao"] is None and r["melhor_dia"] == ""


def test_buscas_do_ano_com_o_ramo_e_a_cidade_que_mais_apareceram():
    r = conta(buscas=[busca(20), busca(30, ramo="dentista"), busca(40, ramo="Padarias", cidade="Bauru - SP"), busca(99, em="2025-07-01T12:00:00")])
    assert (r["buscas"], r["leads"], r["cidades"]) == (3, 70, 2)
    assert r["ramo_top"] == "Padarias" and r["cidade_top"] == "Bauru - SP"
    assert [c["total"] for c in r["top_cidades"]] == [40, 30] and [c["total"] for c in r["top_ramos"]] == [40, 30]
    assert r["mes_campeao"] == 5 and r["serie"] == "leads" and not r["vazia"]


def test_virada_do_ano_e_no_horario_de_brasilia():
    r = conta(buscas=[busca(5, em="2027-01-01T01:30:00"), busca(7, em="2026-01-01T01:30:00")])
    assert r["leads"] == 5 and r["meses"][11] == 5


def test_abordagem_da_fila_copiada_para_a_conversa_conta_uma_vez():
    fila = [{"id": "f1", "lead_id": "L1", "status": "enviado", "enviado_em": D, "texto": "Oi! Tudo bem?", "contato": {"phone": "(14) 98888-7777"}},
            {"id": "f2", "lead_id": "L2", "status": "enviado", "enviado_em": D, "texto": "Oi!", "contato": {"phone": "14 97777-6666"}},
            {"id": "f3", "lead_id": "L3", "status": "falhou", "texto": "Oi!", "contato": {"phone": "14 96666-5555"}}]
    itens = [{"id": "L1", "etapa": "Respondeu", "origem": "salvo", "historico": [{"para": "Contato Enviado", "em": D}]}]
    conversas = [{"contato": "5514988887777", "mensagens": [msg("robo", "Oi!  Tudo bem?", origem="abordagem"), msg("contato"), msg("robo", "Que bom!"), msg("voce", "Aqui é o Rômulo")]}]
    r = conta(fila=fila, itens=itens, conversas=conversas)
    assert r["abordados"] == 2 and r["mensagens_enviadas"] == 4 and r["mensagens_recebidas"] == 1
    assert r["conversas"] == r["responderam"] == 1 and r["respostas_do_robo"] == 1


def test_conversa_sem_resposta_nossa_e_robo_do_outro_lado_nao_sao_atendidas():
    r = conta(conversas=[{"contato": "1", "mensagens": [msg("robo"), msg("contato")]},
                         {"contato": "2", "contato_robo": True, "classificado": True, "mensagens": [msg("contato"), msg("robo")]}])
    assert r["conversas"] == 0 and r["responderam"] == 0


def test_reunioes_e_vendas_so_do_ano_e_venda_desfeita_nao_conta():
    def item(i, etapa, *passos, **k):
        return {"id": i, "etapa": etapa, "origem": "salvo", "historico": [{"para": p, "em": e} for p, e in passos], **k}
    r = conta(itens=[item("a", "Fechado", ("Reunião", D), ("Fechado", D)), item("b", "Fechado", ("Fechado", "2025-03-01T12:00:00+00:00")),
                     item("c", "Perdido", ("Reunião", D), ("Fechado", D), ("Perdido", D)), item("d", "Fechado", criado=D)])
    assert r["reunioes"] == 2 and r["vendas"] == 2


def test_reuniao_segue_o_pipeline_mesmo_sem_historico():
    def item(i, etapa, *passos, **k):
        return {"id": i, "etapa": etapa, "origem": "salvo", "criado": D, "historico": [{"para": p, "em": D} for p in passos], **k}
    r = conta(itens=[item("a", "Reunião"), item("b", "Reunião", "Contato Enviado", "Reunião"), item("c", "Reunião", criado="2025-05-01T12:00:00+00:00"),
                     item("d", "Contato Enviado", "Reunião", "Contato Enviado"), item("e", "Proposta"), item("f", "Proposta", "Reunião", "Proposta")])
    assert r["reunioes"] == 3              # a, b, f: "d" voltou atrás e "c" é do ano passado


def test_site_refeito_e_busca_repetida_contam_uma_vez():
    r = conta(sites=[{"id": 1, "lead_id": "L1", "created_at": D}, {"id": 2, "lead_id": "L1", "created_at": D}, {"id": 3, "lead_id": "L2", "created_at": D}],
              buscas=[busca(60, cidade="Itu, SP, Brazil"), busca(100, cidade="Itu, SP, Brasil"), busca(20, cidade="Itu, SP")])
    assert (r["sites"], r["leads"], r["buscas"], r["cidades"], r["cidade_top"]) == (2, 100, 3, 1, "Itu, SP")


def test_responderam_e_parte_dos_abordados():
    itens = [{"id": "L1", "etapa": "Respondeu", "origem": "salvo", "criado": D, "historico": []}, {"id": "L2", "etapa": "Contato Enviado", "origem": "salvo", "criado": D},
             {"id": "L3", "etapa": "Respondeu", "origem": "inbound_whatsapp", "criado": D}]
    r = conta(itens=itens, conversas=[{"contato": "1", "lead_id": "L3", "mensagens": [msg("contato"), msg("voce")]},
                                      {"contato": "2", "origem_chat": True, "mensagens": [msg("contato"), msg("voce")]}])
    assert (r["abordados"], r["responderam"], r["conversas"]) == (2, 1, 1)


def test_previas_abertas_de_um_ano_para_o_outro():
    r = conta(aberturas=[{"primeira": D, "ultima": D, "visitas": 4}, {"primeira": "2025-12-30T12:00:00+00:00", "ultima": D, "visitas": 9, "historico": ["2025-12-30T12:00:00+00:00", D]},
                         {"primeira": "2025-01-01T12:00:00+00:00", "ultima": "2025-01-02T12:00:00+00:00", "visitas": 2, "historico": []}],
              sites=[{"created_at": D}, {"created_at": "2025-01-02T12:00:00"}])
    assert (r["previas_abertas"], r["aberturas"], r["sites"], r["dias_ativos"]) == (2, 5, 1, 1)


def test_melhor_horario_so_com_respostas_suficientes():
    assert conta(conversas=[{"contato": "1", "mensagens": [msg("contato")] * 9}])["melhor_dia"] == ""
    r = conta(conversas=[{"contato": "1", "mensagens": [msg("contato")] * 10}])
    assert (r["melhor_dia"], r["melhor_hora"]) == ("terça", 11) and r["horas"][11] == 10 and r["fora_do_horario"] == 0


def test_fora_do_horario_comercial_no_relogio_de_brasilia():
    noite, sabado = "2026-05-12T23:30:00+00:00", "2026-05-16T14:00:00+00:00"       # terça 20h30 e sábado 11h
    r = conta(conversas=[{"contato": "1", "mensagens": [msg("contato")] * 5 + [msg("contato", em=noite)] * 3 + [msg("contato", em=sabado)] * 2}])
    assert r["fora_do_horario"] == 50 and sum(r["horas"]) == 10


def test_dado_estranho_nao_derruba():
    r = conta(buscas=[busca(None, em=None), busca(3, em="ontem")], itens=[{"id": "x", "etapa": "Fechado", "historico": None}], fila=[{"status": "enviado", "contato": None, "enviado_em": D}],
              conversas=[{"mensagens": None}], aberturas=[{}], visitas=[{}])
    assert r["mensagens_enviadas"] == 1


@pytest.mark.parametrize("mes,ano", [((2026, 12, 28), 2026), ((2027, 1, 20), 2026), ((2027, 2, 1), 2027)])
def test_em_janeiro_ainda_e_a_do_ano_que_acabou(mes, ano):
    assert retrospectiva.ano_da_vez(datetime(*mes, 12, tzinfo=timezone.utc)) == ano


def test_cada_usuario_ve_so_o_seu(client, rodar, monkeypatch):
    from app import database

    async def semear():
        async with database.AsyncSessionLocal() as s:
            for dono, n in (("retro_ana", 12), ("retro_bia", 70), ("retro_ana~empresa", 5)):
                s.add(DBSearchHistory(id=f"b-{dono}", niche="Dentistas", location="Bauru", total_leads=n, timestamp="2026-05-12T14:00:00", owner_uid=dono))
            await s.commit()
    rodar(semear)
    try:
        def ver(uid, **h):
            CURRENT_UID["value"] = uid
            return client.get("/api/retrospectiva?ano=2026", headers=h).json()["leads"]
        assert (ver("retro_ana"), ver("retro_bia"), ver("retro_ana", **{"X-Modo": "empresa"}), ver("retro_carla")) == (12, 70, 5, 0)

        # a segunda abertura usa o resultado guardado, sem reler as conversas
        async def nao(*_a, **_k):
            raise AssertionError("releu as conversas")
        monkeypatch.setattr(robo_store, "listar_conversas", nao)
        assert ver("retro_ana") == 12
        assert client.get("/api/retrospectiva?ano=2019").status_code == 400
    finally:
        CURRENT_UID["value"] = "alice"
