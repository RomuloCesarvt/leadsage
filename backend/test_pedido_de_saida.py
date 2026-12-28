"""Quem pede para parar não recebe mais nada: com o robô pausado, desligado, sem IA, com o número escrito de outro jeito ou já na fila."""
import pytest

from app import ai_robo, conector_whatsapp, fila_envio, pipeline_store, robo_service, robo_store
from test_robo import CFG, Envio, com_robo, ia, msg, rodar  # noqa: F401


@pytest.mark.parametrize("texto", [
    "pare", "SAIR.", "Sair da lista", "pare com isso", "não quero mais receber mensagens", "não quero receber mais mensagens de vocês", "para de me mandar mensagem",
    "pare de me enviar mensagens", "não me envie mais", "não mandem mais nada", "tire meu número da lista", "me tire da lista", "me exclui da sua lista",
    "não me mandem mensagem", "remove meu contato", "não quero receber propaganda", "parem com isso, não me escrevam mais", "vou te bloquear",
    "vou denunciar esse número", "por favor não me chamem mais", "me tira daqui",
])
def test_pedidos_reconhecidos(texto):
    assert ai_robo.pediu_para_sair(texto)


@pytest.mark.parametrize("texto", [
    "me tira uma dúvida", "me tira uma dúvida, quanto custa?", "sair caro?", "cancelar o quê?", "não me mande áudio, não consigo ouvir",
    "não me chame de senhor", "tira meu telefone do site e põe outro", "não me mandou o link ainda", "não recebi mais mensagens de vocês",
    "para mim está bom", "pode me mandar mensagem amanhã", "não quero receber só por indicação", "vocês podem parar aqui amanhã?", "quanto vai sair?",
])
def test_conversa_normal_nao_vira_saida(texto):
    assert not ai_robo.pediu_para_sair(texto)


def guardar(rodar, m, **k):
    cid = robo_store.id_da_conversa(m.canal, m.contato)
    rodar(robo_store.salvar_conversa, CFG["uid"], {"id": cid, "canal": m.canal, "contato": m.contato, "mensagens": [], "robo_ativo": True, "optout": False,
                                                   "precisa_humano": False, "motivo": "", **k})
    return cid


@pytest.mark.parametrize("adiar", [False, True])
@pytest.mark.parametrize("estado,cfg", [({"robo_ativo": False}, {}), ({"precisa_humano": True, "motivo": "quer negociar"}, {}), ({}, {"ativo": False})])
def test_vale_mesmo_com_o_robo_parado_e_sem_responder(com_robo, rodar, estado, cfg, adiar):
    envio = Envio()
    guardar(rodar, msg(), **estado)
    c = rodar(robo_service.processar, {**CFG, **cfg}, msg("pare"), gerar=ia(), enviar=envio, adiar=adiar)
    assert c["optout"] and not c["robo_ativo"] and envio.enviados == []
    assert rodar(pipeline_store.obter, CFG["uid"], c["lead_id"])["etapa"] == "Perdido"


def test_robo_ligado_se_despede_mesmo_com_a_ia_fora(com_robo, rodar, monkeypatch):
    def fora(): raise RuntimeError("sem chave")
    monkeypatch.setattr(robo_service, "_gerador_padrao", fora)
    envio = Envio()
    c = rodar(robo_service.processar, CFG, msg("pare"), enviar=envio)
    assert c["optout"] and len(envio.enviados) == 1 and envio.enviados[0][2] == ai_robo.RESPOSTA_SAIDA


def test_pedido_antigo_que_ninguem_marcou_impede_religar(com_robo, rodar, client):
    cid = guardar(rodar, msg(), robo_ativo=False, mensagens=[{"de": "contato", "texto": "pare", "em": "2026-01-01T00:00:00+00:00"}, {"de": "voce", "texto": "ok"}])
    assert client.post(f"/api/robo/conversas/{cid}/robo", json={"ativo": True}).status_code == 409
    guardar(rodar, msg(), robo_ativo=False, mensagens=[{"de": "contato", "texto": "pare"}, {"de": "contato", "texto": "mudei de ideia, quanto custa?"}])
    assert client.post(f"/api/robo/conversas/{cid}/robo", json={"ativo": True}).status_code == 200


def test_formas_do_numero():
    assert robo_store.formas_do_numero("(14) 99800-3784") == ["5514998003784", "551498003784"]
    assert robo_store.formas_do_numero("551498003784") == ["551498003784", "5514998003784"]
    assert robo_store.formas_do_numero("1432221100") == ["551432221100"] and robo_store.formas_do_numero("") == []


def test_saida_vale_com_e_sem_o_nove(com_robo, rodar):
    rodar(robo_store.salvar_conversa, "nove", {"id": "whatsapp_551498003784", "canal": "whatsapp", "contato": "551498003784", "optout": True,
                                               "mensagens": [{"de": "contato", "texto": "pare"}]})
    r = rodar(fila_envio.guardar_rascunho, "nove", {"id": "L", "company": "P", "phone": "14998003784", "socials": {}}, "Oi?")
    assert r["resultado"] == "recusado" and "não receber" in r["motivo"]


def test_mensagem_ja_aprovada_nao_sai(com_robo, rodar, monkeypatch):
    uid = "gate"
    r = rodar(fila_envio.guardar_rascunho, uid, {"id": "G", "company": "P", "phone": "14998003784", "socials": {}}, "Oi?")
    item = rodar(fila_envio.obter, uid, r["item_id"]); item.update({"status": "pendente", "prioridade": 1})
    rodar(fila_envio._gravar, uid, item)
    async def sem_limpeza(*a, **k): return {}
    monkeypatch.setattr(fila_envio, "reconciliar", sem_limpeza)
    rodar(robo_store.salvar_conversa, uid, {"id": "whatsapp_551498003784", "canal": "whatsapp", "contato": "551498003784", "optout": True, "mensagens": []})
    t = rodar(conector_whatsapp.tarefas, {"uid": uid, "ativo": True})
    assert t["tarefas"] == [] and rodar(fila_envio.obter, uid, r["item_id"])["status"] == "pulado"
