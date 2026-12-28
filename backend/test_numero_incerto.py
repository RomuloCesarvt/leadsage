"""O WhatsApp não respondeu se o número existe: a mensagem volta para a fila, em vez de virar "não tem WhatsApp"."""
from datetime import timedelta

from app import conector_whatsapp as cw, fila_envio, robo_store
from test_robo import com_robo, rodar  # noqa: F401

INCERTO = "[incerto] O WhatsApp não respondeu se esse número existe."


def _item(rodar, **extra):
    rodar(fila_envio._gravar, "alice", {"id": "n1", "lead_id": "L1", "canal": "whatsapp", "status": "enviando", "contato": {"phone": "14998003784"},
                                        "texto": "oi", "criado": "2026-10-14", **extra})


def test_volta_sozinha_para_a_fila_sem_gastar_o_limite_nem_pausar(client, com_robo, rodar):
    client.post("/api/robo/conector/gerar")
    canal = rodar(robo_store.canal_do_usuario, "alice")
    agora = cw._agora_dt()
    for vez in (1, 2):
        canal["cw_frio_dia"], canal["cw_frio_n"] = agora.strftime("%Y-%m-%d"), 4
        _item(rodar, conferencias=vez - 1)
        assert rodar(cw.registrar_resultado, canal, "fila:n1", False, INCERTO)
        i = rodar(fila_envio.obter, "alice", "n1")
        assert i["status"] == "pendente" and i["conferencias"] == vez and canal["cw_frio_n"] == 3
        assert not cw._disponivel(i, agora + timedelta(minutes=19)) and cw._disponivel(i, agora + timedelta(minutes=20 * vez + 1))
    assert not canal.get("cw_falhas") and not canal.get("cw_pausa_ate")


def test_depois_de_tres_conferencias_pede_ajuda_sem_dizer_que_nao_tem_whatsapp(client, com_robo, rodar):
    client.post("/api/robo/conector/gerar")
    canal = rodar(robo_store.canal_do_usuario, "alice")
    _item(rodar, conferencias=2, nao_antes="2999-01-01T00:00:00+00:00")
    rodar(cw.registrar_resultado, canal, "fila:n1", False, INCERTO)
    i = rodar(fila_envio.obter, "alice", "n1")
    assert i["status"] == "falhou" and "[incerto]" not in i["motivo"] and not cw._NUMERO_SEM_WHATSAPP.search(i["motivo"])
    assert rodar(cw.enviar_agora, "alice", "n1")
    assert cw._disponivel(rodar(fila_envio.obter, "alice", "n1"), cw._agora_dt())


def test_nuvem_corrigida_devolve_para_a_fila_quem_falhou_por_engano(client, com_robo, rodar):
    chave = client.post("/api/robo/conector/gerar").json()["chave"]
    h = {"x-conector-key": chave}
    ping = lambda v: client.post("/api/conector/ping", headers=h, json={"numero": "5514999019705", "status": "ready", "versao": v})
    assert ping("3.0.10").status_code == 200
    _item(rodar, status="falhou", motivo="Esse número não está no WhatsApp.")
    ping("3.0.10")
    assert rodar(fila_envio.obter, "alice", "n1")["status"] == "falhou"
    ping("3.0.10.2")
    assert rodar(fila_envio.obter, "alice", "n1")["status"] == "pendente"


def test_zero_do_interurbano_nao_estraga_o_numero():
    for bruto in ("(014) 99800-3784", "+55 (014) 99800-3784", "14998003784", "5514998003784"):
        assert cw.telefone_whatsapp(bruto) == "5514998003784"
    assert cw.telefone_whatsapp("(14) 3222-1100") == "551432221100" and cw.telefone_whatsapp("") == ""
