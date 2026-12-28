"""Criador de logos: o que a IA devolve passa por uma peneira antes de virar desenho."""
from app import logos_ia

BOA = {"icone": "tooth", "fonte": "Outfit", "cor": "#0E7490", "cor2": "#22D3EE", "estilo": "moderno", "conceito": "Um dente simples."}


def test_descarta_o_que_nao_da_para_desenhar():
    r = logos_ia.normalizar({"ideias": [BOA, BOA, {**BOA, "icone": "whatsapp-logo"}, {**BOA, "icone": "../../x"}, {**BOA, "icone": "leaf", "cor": "red"}, "texto",
                                        {**BOA, "icone": "Paw Print", "fonte": "arial", "cor2": "", "estilo": "x"}, {**BOA, "icone": "leaf-fill"}]})
    assert [i["icone"] for i in r] == ["tooth", "paw-print", "leaf"]
    assert r[0]["fonte"] == "outfit" and r[1]["fonte"] == "" and r[1]["cor2"] == r[1]["cor"] and r[1]["estilo"] == "moderno"
    assert logos_ia.normalizar(None) == logos_ia.normalizar({"ideias": None}) == []


def test_rota(client, monkeypatch, com_plano):
    com_plano()
    visto = {}
    monkeypatch.setattr(logos_ia, "build_client", lambda _k: None)
    monkeypatch.setattr("app.main.settings.GEMINI_API_KEY", "teste")
    monkeypatch.setattr(logos_ia, "gerar_json", lambda _c, p, **k: visto.update(p=p, prazo=k["prazo"]) or {"ideias": [BOA]})
    r = client.post("/api/logos/ideias", json={"nome": "Sorriso Bom", "ramo": "Dentista", "estilo": "moderno", "descricao": "azul"})
    assert r.status_code == 200 and r.json()["ideias"][0]["icone"] == "tooth" and "Sorriso Bom" in visto["p"]
    import time
    assert 5 < visto["prazo"] - time.monotonic() <= 22      # horário limite, não duração
    assert client.post("/api/logos/ideias", json={"nome": "  "}).status_code == 400

    def caiu(*_a, **_k):
        raise logos_ia_erro("sem modelo")
    from app.ai_client import AIIndisponivel as logos_ia_erro
    monkeypatch.setattr(logos_ia, "gerar_json", caiu)
    assert client.post("/api/logos/ideias", json={"nome": "Sorriso"}).status_code == 503
