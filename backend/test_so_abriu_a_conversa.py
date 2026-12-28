"""O print do Luiz: "agradece seu contato. Como posso ajudar?" não é um sim. O robô explica a proposta e pede licença, sem mandar o link."""
import pytest

from app import ai_robo, robo_service, robo_store
from test_robo import com_robo, rodar  # noqa: F401

ABORDAGEM = "Oi! Vi a ARTICULARI no Google e montei uma prévia de como o site poderia ficar. Posso te mostrar? É rapidinho, sem compromisso."
LUIZ = "Luiz Felipe Paes, Fisioterapeuta, agradece seu contato. Como posso ajudar?"
URL = "https://leadsageofc.vercel.app/s/articulari-7cfe8810"
LEAD = {"id": "L1", "company": "ARTICULARI", "site_publicado": URL}
BOA = {"mensagens": ["Escrevi porque muita gente procura fisioterapia em Botucatu e não acha a agenda de vocês com facilidade.", "Quer dar uma olhada em como poderia ficar?"]}
COM_LINK = {"mensagens": ["Claro, Luiz Felipe. Preparei uma prévia para atrair mais pacientes.", f"Segue o link: {URL}. É só abrir e me dizer o que achou."]}


def conversa(*falas):
    return [{"de": "robo", "texto": ABORDAGEM}] + [{"de": "contato", "texto": f} for f in falas]


def decidir(falas, *respostas, lead=LEAD, sdr=None, cfg=None):
    pedidos = []

    def gerar(p):
        pedidos.append(p)
        return dict(respostas[min(len(pedidos), len(respostas)) - 1])
    return ai_robo.decidir(falas, "whatsapp", {"name": "Rômulo"}, cfg or {}, lead, gerar, None, sdr), pedidos


@pytest.mark.parametrize("fala", [
    LUIZ, "Olá! Em que podemos ajudar?", "Boa tarde", "Oi, tudo bem?", "Do que se trata?", "Pois não?", "Pode falar", "Quem é?", "Como assim?", "Não entendi, que prévia?",
    "Clínica Vida agradece sua mensagem. Envie sua dúvida que já vamos te atender. Como podemos ajudá-lo?", "Qual seria a proposta?", "Me explica melhor",
])
def test_abrir_a_conversa_nao_e_aceite(fala):
    falas = conversa(fala)
    assert ai_robo.so_abriu_a_conversa(falas) and not ai_robo.aceitou_a_previa(falas) and not ai_robo.pediu_o_link(fala)


@pytest.mark.parametrize("fala", ["Pode sim", "Claro, manda", "Quero ver", "Boa tarde, pode mandar", "Agradeço o contato, pode enviar o link", "Tenho interesse", "Oi! Me mostra",
                                  "Quanto custa?", "Já tenho site", "Não tenho interesse"])
def test_quem_aceita_ou_fala_de_outra_coisa_segue_como_antes(fala):
    assert not ai_robo.so_abriu_a_conversa(conversa(fala))


def test_link_sem_aceite_e_recusado_e_a_ia_reescreve():
    d, pedidos = decidir(conversa(LUIZ), COM_LINK, BOA)
    assert "SÓ ABRIU A CONVERSA" in pedidos[0] and ai_robo.ERRO_LINK_SEM_ACEITE in pedidos[1]
    assert d.mensagens == BOA["mensagens"] and not d.passar_para_humano and not d.criar_previa and d.sdr["explicou_proposta"]


@pytest.mark.parametrize("teimosa", [COM_LINK, {"mensagens": [], "automatica": True}])
def test_se_a_ia_insiste_ou_se_cala_sai_a_explicacao_pronta(teimosa):
    d, _ = decidir(conversa(LUIZ), teimosa)
    texto = " ".join(d.mensagens)
    assert "http" not in texto and "ARTICULARI" in texto and texto.count("?") == 1 and not d.passar_para_humano and not d.automatica


def test_sem_site_criado_nao_cria_previa_antes_do_aceite():
    d, _ = decidir(conversa(LUIZ), {"mensagens": ["Perfeito! Aqui está a prévia: [LINK_DA_PREVIA]"], "enviar_previa": True}, lead={"id": "L1", "company": "ARTICULARI"})
    assert not d.criar_previa and "LINK" not in " ".join(d.mensagens)


def test_depois_da_explicacao_o_sim_manda_o_link():
    d, _ = decidir(conversa(LUIZ), COM_LINK)
    falas = conversa(LUIZ) + [{"de": "robo", "texto": t} for t in d.mensagens] + [{"de": "contato", "texto": "pode sim"}]
    d2, pedidos = decidir(falas, BOA, sdr=d.sdr)
    assert URL in " ".join(d2.mensagens) and not pedidos


def test_saudacao_automatica_junto_do_aceite_nao_esconde_o_sim():
    assert ai_robo.aceitou_a_previa(conversa(LUIZ, "Pode sim"))


def test_explica_uma_vez_e_depois_a_automatica_fica_sem_resposta():
    falas = conversa(LUIZ) + [{"de": "robo", "texto": "Eu crio sites."}, {"de": "contato", "texto": "Olá! Como podemos ajudar?"}]
    d, _ = decidir(falas, {"mensagens": [], "automatica": True}, sdr={"explicou_proposta": True})
    assert d.automatica and not d.mensagens
    d, pedidos = decidir(conversa(LUIZ) + [{"de": "robo", "texto": "Eu crio sites."}, {"de": "contato", "texto": LUIZ}], BOA, sdr={"explicou_proposta": True})
    assert d.automatica and not pedidos                       # a mesma saudação de novo: é robô, silêncio


def test_menu_automatico_continua_sem_resposta():
    d, pedidos = decidir(conversa("Agradecemos seu contato! Como podemos ajudar? Digite 1 para agendar"), BOA)
    assert d.automatica and not pedidos


def test_modo_empresa_explica_o_servico_sem_falar_de_previa():
    d, pedidos = decidir(conversa("Em que posso ajudar?"), {"mensagens": ["Fazemos limpeza de ar-condicionado aí na região.", "Quer um orçamento?"]}, cfg={"oferta": {"servico": "ar"}})
    assert "visita ou um orçamento" in pedidos[0].split("SÓ ABRIU A CONVERSA")[1] and d.mensagens


def test_ia_fora_do_ar_a_explicacao_sai_do_codigo():
    c = {"mensagens": conversa(LUIZ)}
    d = robo_service._decisao_de_reserva(c, None, {})
    assert d and "http" not in d.resposta and d.sdr["explicou_proposta"]
    assert robo_service._decisao_de_reserva({**c, "sdr": d.sdr}, None, {}) is None


def test_ponto_colado_no_link_nao_quebra_a_pagina(client, monkeypatch):
    from app import main

    async def html(slug):
        return "<html>ok</html>" if slug == "articulari-7cfe8810" else None
    monkeypatch.setattr(main, "html_publico", html)
    assert client.get("/s/articulari-7cfe8810.").status_code == 200 and client.get("/s/articulari-7cfe8810").status_code == 200
    assert client.get("/s/outro.").status_code == 404


def test_conversa_inteira_do_luiz_sai_sem_link_e_o_link_sai_limpo_quando_ele_aceita(com_robo, rodar):
    from app import meta_canais
    enviados = []

    async def enviar(canal, contato, texto, cfg, **_):
        enviados.append(texto)
        return f"m{len(enviados)}"
    cfg = {"uid": "alice", "ativo": True}

    def chega(texto, n, resposta):
        msg = meta_canais.Recebida(canal="whatsapp", contato="5514997912288", nome="Luiz", texto=texto, meta_id=f"w{n}", momento=0)
        return rodar(robo_service.processar, cfg, msg, gerar=lambda _p: dict(resposta), enviar=enviar)
    rodar(robo_store.salvar_conversa, "alice", {"id": robo_store.id_da_conversa("whatsapp", "5514997912288"), "canal": "whatsapp", "contato": "5514997912288", "nome": "Luiz",
                                                "robo_ativo": True, "mensagens": [{"de": "robo", "texto": ABORDAGEM, "em": "2026-12-28T15:58:00"}], "atualizado": "2026-12-28T15:58:00"})
    chega(LUIZ, 1, COM_LINK)
    assert len(enviados) == 2 and "http" not in " ".join(enviados)
    chega("E qual seria o prazo?", 2, {"mensagens": ["Depende do material, costuma ser rápido. Um exemplo: https://exemplo.com/s/a-1."]})
    assert enviados[-1].endswith("https://exemplo.com/s/a-1")
