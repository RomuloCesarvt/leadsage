"""As ações da Equipe de IA: rascunho na fila (nunca envio), retorno que não some, preço inventado que não chega à proposta."""
from app import equipe, fila_envio, pipeline_store, robo_store
from test_robo import com_robo, rodar  # noqa: F401

UID = "ana-acoes"


def lead(i, fone):
    return {"id": i, "company": f"Padaria {i}", "phone": fone, "socials": {}}


def conversa(fone, falas, **k):
    cid = robo_store.id_da_conversa("whatsapp", fone)
    return {"id": cid, "canal": "whatsapp", "contato": fone, "mensagens": falas, "atualizado": robo_store.agora(), **k}


def itens(rodar, lid): return [i for i in rodar(fila_envio.listar, UID) if i["lead_id"] == lid]


def test_entra_como_rascunho_e_nao_duplica(com_robo, rodar):
    r = rodar(fila_envio.guardar_rascunho, UID, lead("A1", "5514991110001"), "Oi, tudo bem?", "Redator")
    assert r["resultado"] == "criado"
    i = itens(rodar, "A1")[0]
    assert i["status"] == "rascunho" and i["canal"] == "whatsapp" and "wa.me" in i["link"] and "retorno" not in i
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A1", "5514991110001"), "Outro")["resultado"] == "ja_tem_rascunho"
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A1", "5514991110001"), "Outro", substituir=True)["resultado"] == "atualizado"
    abertos = [x for x in itens(rodar, "A1") if x["status"] == "rascunho"]
    assert [x["texto"] for x in abertos] == ["Outro"]


def test_mensagem_ja_aprovada_nao_e_trocada(com_robo, rodar):
    r = rodar(fila_envio.guardar_rascunho, UID, lead("A2", "5514991110002"), "Oi?")
    i = itens(rodar, "A2")[0]; i["status"] = "pendente"; rodar(fila_envio._gravar, UID, i)
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A2", "5514991110002"), "Troca", substituir=True)["resultado"] == "recusado"
    assert itens(rodar, "A2")[0]["texto"] == "Oi?" and r["item_id"] == i["id"]


def test_retorno_sobrevive_a_limpeza_e_cai_se_a_pessoa_responder(com_robo, rodar):
    fone = "5514991110003"
    antiga = {"de": "contato", "texto": "vou pensar", "em": "2026-01-01T10:00:00+00:00"}
    rodar(robo_store.salvar_conversa, UID, conversa(fone, [antiga]))
    rodar(fila_envio.guardar_rascunho, UID, lead("A3", fone), "Lembrei de você")
    assert itens(rodar, "A3")[0]["retorno"] is True and itens(rodar, "A3")[0]["ja_contatado"]
    rodar(fila_envio.reconciliar, UID, True)
    assert itens(rodar, "A3")[0]["status"] == "rascunho"
    rodar(robo_store.salvar_conversa, UID, conversa(fone, [antiga, {"de": "contato", "texto": "voltei", "em": "2099-01-01T10:00:00+00:00"}]))
    rodar(fila_envio.reconciliar, UID, True)
    assert itens(rodar, "A3")[0]["status"] == "pulado"


def test_quem_pediu_para_sair_e_texto_de_robo_sao_recusados(com_robo, rodar):
    fone = "5514991110004"
    rodar(robo_store.salvar_conversa, UID, conversa(fone, [{"de": "contato", "texto": "sair", "em": robo_store.agora()}], optout=True))
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A4", fone), "Oi?")["resultado"] == "recusado"
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A5", "5514991110005"), "Oi, sou um robô")["resultado"] == "recusado"
    assert rodar(fila_envio.guardar_rascunho, UID, lead("A6", ""), "Oi?")["resultado"] == "recusado"
    assert not itens(rodar, "A4") and not itens(rodar, "A5")


def test_opcoes_so_aceitam_preco_informado():
    op = lambda v: {"nome": "X", "inclui": ["site"], "valor": v}
    r = equipe.opcoes_da_proposta([op("R$ 1.500,00"), op("R$ 900"), op("definir"), op("4ª fora")], "site por 1500")
    assert [o["valor"] for o in r] == ["R$ 1.500,00", "", ""]
    assert equipe.opcoes_da_proposta("lixo", "") == [] and equipe.opcoes_da_proposta([{"nome": "vazia"}], "") == []


def test_rota_para_fila(com_robo, client):
    pedir = lambda **k: client.post("/api/equipe/para-fila", json={"agente": "redator", "lead_id": "RT1", "texto": "Oi, tudo bem?", **k})
    assert pedir().status_code == 404
    assert client.post("/api/pipeline/sync", json={"leads": [lead("RT1", "5514991110009")]}).status_code == 200
    r = pedir()
    assert r.status_code == 200 and r.json()["resultado"] == "criado"
    achado = [i for i in client.get("/api/robo/fila").json()["itens"] if i["lead_id"] == "RT1"]
    assert achado[0]["status"] == "rascunho" and achado[0]["gancho"] == "Escrita por: Redator de abordagem"
    assert pedir().json()["resultado"] == "ja_tem_rascunho"


def test_retorno_enviado_nao_puxa_o_card_para_tras(com_robo, rodar):
    l = lead("A7", "5514991110007")
    rodar(pipeline_store.registrar, UID, l, "Proposta")
    r = rodar(fila_envio.guardar_rascunho, UID, l, "Oi?")
    rodar(fila_envio.marcar_enviado, UID, r["item_id"])
    assert rodar(pipeline_store.obter, UID, "A7")["etapa"] == "Proposta"
