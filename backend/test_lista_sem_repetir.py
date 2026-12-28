"""Quem já recebeu mensagem não volta para a lista de escolher leads, seja qual for o jeito de o número estar escrito."""
import pytest

from app import espelho_whatsapp, fila_envio, pipeline_store, robo_store
from test_robo import com_robo, rodar  # noqa: F401

K = pipeline_store.chave_do_telefone


@pytest.mark.parametrize("a,b", [
    ("(14) 3222-1100", "551432221100"),            # fixo com WhatsApp Business
    ("(81) 99800-3784", "558198003784"),           # celular que o WhatsApp guarda sem o 9
    ("+55 14 99800-3784", "14998003784"), ("014 99800-3784", "5514998003784"), ("(55) 99811-2233", "555598112233"),
])
def test_mesmo_numero_em_formatos_diferentes(a, b):
    assert K(a) == K(b) != "" and pipeline_store.mesmo_telefone(a, b)


def test_numeros_diferentes_nao_se_misturam():
    assert K("14998003784") != K("11998003784") and K("123") == "" == K(None)
    assert not pipeline_store.mesmo_telefone("1432221100", "5132221100")


def test_conversa_sem_o_nove_e_contato_novo_do_whatsapp_contam(com_robo, rodar):
    uid = "lista1"
    for i, f in (("S", "81998003784"), ("F", "1432221100"), ("L", "11964623668"), ("N", "11911112222")):
        rodar(pipeline_store.registrar, uid, {"id": i, "company": i, "phone": f}, "", "salvo")
    rodar(robo_store.salvar_conversa, uid, {"id": "whatsapp_558198003784", "canal": "whatsapp", "contato": "558198003784",
                                            "mensagens": [{"de": "voce", "texto": "oi"}], "atualizado": "2026-12-01T10:00:00"})
    rodar(espelho_whatsapp.salvar_chats, uid, [{"id": "551432221100@c.us", "nome": "F"}, {"id": "128625865191513@lid", "nome": "L", "telefone": "5511964623668"},
                                               {"id": "128625865191514@lid", "nome": "sem numero"}])
    rodar(fila_envio.reconciliar, uid, True)
    assert {i["id"]: i["etapa"] for i in rodar(pipeline_store.listar, uid)} == {"S": "Contato Enviado", "F": "Contato Enviado", "L": "Contato Enviado", "N": "Novo Lead"}


def test_historico_longo_nao_faz_o_lead_antigo_voltar(com_robo, rodar, client):
    uid = "alice"
    antigo = {"id": "velho", "lead_id": "LV", "canal": "whatsapp", "status": "enviado", "criado": "2020-01-01T00:00:00", "contato": {"phone": "1433334444"}, "texto": "oi"}
    rodar(fila_envio._gravar, uid, antigo)
    for n in range(205):
        rodar(fila_envio._gravar, uid, {"id": f"n{n}", "lead_id": f"X{n}", "canal": "email", "status": "pulado", "criado": "2026-12-01T00:00:00", "contato": {}, "texto": ""})
    r = client.get("/api/robo/fila").json()
    assert "velho" not in {i["id"] for i in r["itens"]}
    assert "LV" in r["leads_abordados"] and K("1433334444") in r["ja_contatados"] and "X1" not in r["leads_abordados"]


def test_conversas_do_whatsapp_de_um_mes_atras_ainda_contam(com_robo, rodar):
    uid = "lista2"
    rodar(espelho_whatsapp._gravar, uid, "chats", {"chats": [{"id": "5514997001122@c.us"}], "em": "2020-01-01T00:00:00+00:00"})
    assert rodar(espelho_whatsapp.ler_chats, uid)[0] == []
    assert K("14997001122") in rodar(fila_envio.contatos_ja_abordados, uid)


def test_servidor_recem_ligado_ja_confere(com_robo, rodar, monkeypatch):
    """Nos primeiros 60 s de vida do servidor a conferencia era pulada e a lista vinha com todo mundo."""
    uid = "lista3"
    rodar(espelho_whatsapp.salvar_chats, uid, [{"id": "5514997001122@c.us"}])
    monkeypatch.setattr(fila_envio.time, "monotonic", lambda: 5.0)
    assert rodar(fila_envio.reconciliar, uid)["ja_contatados"] == [K("14997001122")]
