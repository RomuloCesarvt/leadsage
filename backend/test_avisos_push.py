"""Aviso no celular: criptografia do padrão, quando avisa, quando fica quieto, e que uma falha nunca atrapalha a conversa."""
import json

import pytest
from cryptography.hazmat.primitives.asymmetric import ec, utils
from cryptography.hazmat.primitives import hashes

from app import avisos_push as ap, meta_canais, robo_service, robo_store
from app.config import settings

FCM = "https://fcm.googleapis.com/fcm/send/abc"
UA_PUB = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
UA_AUTH = "BTBZMqHH6r4Tts7J_aSIgg"


@pytest.fixture(autouse=True)
def segredo(monkeypatch):
    monkeypatch.setattr(settings, "WORKER_SECRET", "segredo-de-teste-com-tamanho")


@pytest.fixture
def enviados(monkeypatch):
    """Troca só a entrega na rede; devolve o que teria saído."""
    saida = []

    async def falsa(cliente, a, corpo):
        saida.append((a["endpoint"], json.loads(corpo)))
        return falsa.status
    falsa.status = 201
    saida_fn = falsa
    monkeypatch.setattr(ap, "_entregar", falsa)
    return type("E", (), {"itens": saida, "fn": saida_fn})


def rodar(client, corrotina):
    return client.portal.call(_esperar, corrotina)


async def _esperar(c):
    return await c


def test_criptografia_bate_com_o_exemplo_da_rfc_8291():
    efemera = ec.derive_private_key(int.from_bytes(ap._de_b64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"), ec.SECP256R1())
    corpo = ap.cifrar(b"When I grow up, I want to be a watermelon", UA_PUB, UA_AUTH, efemera, ap._de_b64("DGv6ra1nlYgDCS1FRnbzlw"))
    assert ap._b64(corpo) == ("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_"
                              "yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN")


def test_assinatura_do_servidor_confere_e_a_chave_e_estavel():
    t, k = ap._autorizacao(FCM, agora=1000).removeprefix("vapid t=").split(", k=")
    assert k == ap.chave_publica() == ap.chave_publica()
    cab, corpo, ass = t.split(".")
    dados = json.loads(ap._de_b64(corpo))
    assert dados["aud"] == "https://fcm.googleapis.com" and dados["exp"] == 1000 + 12 * 3600
    b = ap._de_b64(ass)
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ap._de_b64(k)).verify(
        utils.encode_dss_signature(int.from_bytes(b[:32], "big"), int.from_bytes(b[32:], "big")), f"{cab}.{corpo}".encode(), ec.ECDSA(hashes.SHA256()))


def test_so_aceita_servico_de_push_conhecido():
    for u in (FCM, "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-am3p.notify.windows.com/w/?token=x"):
        assert ap.endereco_valido(u), u
    for u in ("http://fcm.googleapis.com/x", "https://fcm.googleapis.com.mau.com/x", "https://mau.com/fcm.googleapis.com", "https://127.0.0.1/x",
              "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://evilpush.apple.com/", "", "https://["):
        assert not ap.endereco_valido(u), u


def _conversa(**k):
    return {"id": "whatsapp_1", "nome": "Clínica Bela", "contato": "5514999990000", "lead_id": "l1", "robo_ativo": True,
            "mensagens": [{"de": "contato", "texto": "Quanto custa?", "em": "2026-01-01", "meta_id": "m1"}], **k}


def test_quando_escolhe_avisar():
    e = lambda c, ligado=True, adiar=False, tr=False: (ap.escolher(c, ligado, adiar, tr) or {}).get("tipo")  # noqa: E731
    assert e(_conversa(), adiar=True) is None                                   # o robô ainda vai responder
    assert e(_conversa(), ligado=False, adiar=True) == "resposta"
    assert e(_conversa(robo_ativo=False), adiar=True) == "resposta"
    assert e(_conversa(precisa_humano=True, motivo="quer fechar")) == "humano"
    assert e(_conversa(precisa_humano=True, motivo="a IA demorou"), tr=True) == "resposta"
    assert e(_conversa(optout=True), ligado=False) is None
    assert e(_conversa(contato_robo=True), ligado=False) is None
    assert e(_conversa(automatica_id="m1")) is None
    assert e(_conversa(lead_id="in_whatsapp_1"), ligado=False) is None          # escreveu direto: o WhatsApp já avisa
    assert e(_conversa(lead_id="in_whatsapp_1", precisa_humano=True, motivo="quer fechar")) == "humano"


def test_rotas_e_isolamento_entre_contas(client, enviados):
    from conftest import CURRENT_UID
    corpo = {"endpoint": FCM, "p256dh": UA_PUB, "auth": UA_AUTH}
    assert client.get("/api/avisos/celular").json()["chave"] == ap.chave_publica()
    assert client.post("/api/avisos/celular", json={**corpo, "endpoint": "https://mau.com/x"}).status_code == 422
    assert client.post("/api/avisos/celular", json={**corpo, "p256dh": "abc"}).status_code == 422
    assert client.post("/api/avisos/celular", json=corpo).json() == {"ok": True, "aparelhos": 1}
    assert client.post("/api/avisos/celular", json=corpo).json()["aparelhos"] == 1     # o mesmo aparelho não duplica
    assert client.post("/api/avisos/celular/teste", json=corpo).status_code == 200
    CURRENT_UID["value"] = "bob"
    assert client.post("/api/avisos/celular/teste", json=corpo).status_code == 404
    client.post("/api/avisos/celular/desligar", json=corpo)
    CURRENT_UID["value"] = "alice"
    assert len(rodar(client, ap.aparelhos("alice"))) == 1
    client.post("/api/avisos/celular/desligar", json=corpo)
    assert rodar(client, ap.aparelhos("alice")) == []


def test_o_mesmo_aparelho_em_outra_conta_so_avisa_a_ultima(client, enviados):
    from conftest import CURRENT_UID
    corpo = {"endpoint": FCM, "p256dh": UA_PUB, "auth": UA_AUTH}
    client.post("/api/avisos/celular", json=corpo)
    CURRENT_UID["value"] = "bob"
    client.post("/api/avisos/celular", json=corpo)
    CURRENT_UID["value"] = "alice"
    assert rodar(client, ap.aparelhos("alice")) == []
    assert len(rodar(client, ap.aparelhos("bob"))) == 1


def test_nao_repete_e_respeita_a_espera(client, enviados):
    async def cena():
        await ap.ativar("alice", FCM, UA_PUB, UA_AUTH)
        c = _conversa(robo_ativo=False)
        r = [await ap.da_conversa("alice~empresa", c, True, True, False, agora=1000)]
        r.append(await ap.da_conversa("alice~empresa", c, True, True, False, agora=9000))        # mesma mensagem
        c["mensagens"].append({"de": "contato", "texto": "Oi?", "meta_id": "m2"})
        r.append(await ap.da_conversa("alice~empresa", c, True, True, False, agora=1100))        # cedo demais
        c["mensagens"].append({"de": "contato", "texto": "Alguém?", "meta_id": "m3"})
        r.append(await ap.da_conversa("alice~empresa", c, True, True, False, agora=1700))
        c.update(precisa_humano=True, motivo="quer fechar")
        r.append(await ap.da_conversa("alice~empresa", c, True, True, False, agora=1701))        # pedir gente fura a espera
        r.append(await ap.da_conversa("alice~empresa", c, True, True, False, agora=1702))        # uma vez só
        return r
    assert rodar(client, cena()) == [True, False, False, True, True, False]
    assert enviados.itens[0][1]["url"] == "/?tela=conversas&modo=empresa"
    assert enviados.itens[-1][1]["titulo"] == "Clínica Bela precisa de você"


def test_aparelho_que_sumiu_e_esquecido(client, enviados):
    async def cena():
        await ap.ativar("alice", FCM, UA_PUB, UA_AUTH)
        enviados.fn.status = 410
        await ap.enviar("alice", "t", "x", "/", "m")
        return await ap.aparelhos("alice")
    assert rodar(client, cena()) == []


def test_mensagem_de_verdade_com_robo_desligado_avisa(client, enviados):
    async def cena():
        from app import pipeline_store
        await ap.ativar("alice", FCM, UA_PUB, UA_AUTH)
        await pipeline_store.registrar("alice", {"id": "l1", "name": "Clínica Bela", "company": "Clínica Bela", "phone": "+5514999990000"}, etapa="Contato Enviado")
        msg = meta_canais.Recebida(canal="whatsapp", contato="5514999990000", nome="Bela", texto="Pode me explicar melhor?", meta_id="m9", momento=0)
        return await robo_service.processar({"uid": "alice", "ativo": False}, msg, adiar=True)
    c = rodar(client, cena())
    assert c["lead_id"] == "l1"
    assert len(enviados.itens) == 1 and "Pode me explicar melhor?" in enviados.itens[0][1]["texto"]


def test_falha_no_aviso_nao_derruba_a_conversa(client, monkeypatch):
    async def quebra(*a, **k):
        raise RuntimeError("banco fora")
    monkeypatch.setattr(ap, "aparelhos", quebra)
    msg = meta_canais.Recebida(canal="whatsapp", contato="5514999990001", nome="Z", texto="Oi", meta_id="m1", momento=0)
    c = rodar(client, robo_service.processar({"uid": "alice", "ativo": True}, msg, adiar=True))
    assert c["mensagens"][-1]["texto"] == "Oi"


def test_abrir_a_previa_avisa_uma_vez_por_visita(client, enviados):
    from app.database import AsyncSessionLocal, DBSite
    import app.main as main

    async def prepara():
        await ap.ativar("alice", FCM, UA_PUB, UA_AUTH)
        async with AsyncSessionLocal() as s:
            s.add(DBSite(id="s1", owner_uid="alice", lead_id="l1", slug="bela-1", company="Clínica Bela"))
            await s.commit()
    rodar(client, prepara())

    async def html(_slug):
        return "<html></html>"
    original, main.html_publico = main.html_publico, html
    try:
        for ua in ("WhatsApp/2.23", "Mozilla/5.0 (iPhone)", "Mozilla/5.0 (iPhone)"):
            assert client.get("/s/bela-1", headers={"user-agent": ua}).status_code == 200
    finally:
        main.html_publico = original
    assert [i[1]["titulo"] for i in enviados.itens] == ["Clínica Bela abriu a prévia do site"]
