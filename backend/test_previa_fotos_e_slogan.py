"""Fotos que não somem quando o banco de imagens recusa, e frase de capa genérica que não passa."""
import asyncio

import pytest

from app import ai_site, banco_imagens, robo_store


@pytest.mark.parametrize("fraco", ["Qualidade que você merece", "Excelência em cada detalhe", "Soluções para o seu negócio"])
def test_slogan_generico_cai_para_o_banco_do_ramo(fraco):
    assert ai_site.slogan_forte(fraco) == ""


def test_slogan_concreto_passa():
    assert ai_site.slogan_forte("Pão quente às seis, café passado na hora") == "Pão quente às seis, café passado na hora"


def test_fotos_vazio_nao_fica_guardado_e_valem_as_ultimas_boas(monkeypatch):
    arm, resposta = {}, []

    async def get(k): return arm.get(k)
    async def put(k, uid, tipo, d): arm[k] = d
    async def busca(*a, **k): return list(resposta)
    monkeypatch.setattr(robo_store, "_sql_get", get)
    monkeypatch.setattr(robo_store, "_sql_put", put)
    monkeypatch.setattr(banco_imagens, "_openverse", busca)
    monkeypatch.setattr(banco_imagens, "_pexels", busca)
    monkeypatch.setattr(banco_imagens, "_cache", {})

    assert asyncio.run(banco_imagens.buscar(termo="zumbido raro"))["imagens"] == []
    assert not banco_imagens._cache                       # o vazio não prende o ramo por 6 h
    chave = "k|termo"
    asyncio.run(banco_imagens._guardar_ultimas(chave, [{"url": "https://x/1.jpg", "fonte": "Pexels"}]))
    assert asyncio.run(banco_imagens._ultimas_boas(chave))[0]["url"] == "https://x/1.jpg"
    assert all("k|" not in k for k in arm)                # a chave da API nunca vai para o banco


def test_pexels_fora_do_ar_usa_o_outro_banco(monkeypatch):
    chamados = []

    async def cai(*a): raise RuntimeError("429")
    async def outro(*a): chamados.append(a); return []
    async def nada(*a): return None
    monkeypatch.setattr(banco_imagens.settings, "PEXELS_API_KEY", "teste")
    monkeypatch.setattr(banco_imagens, "_pexels", cai)
    monkeypatch.setattr(banco_imagens, "_openverse", outro)
    monkeypatch.setattr(robo_store, "_sql_get", nada)
    asyncio.run(banco_imagens.buscar(termo="padaria"))
    assert chamados
