"""Troca de banco sem perder a chave do Conector.

Em 2026-12-11 o banco principal estourou a cota, o sistema passou para o reserva e o Conector do computador ficou recebendo
"chave inválida": a chave e o canal só existiam no banco que saiu. Agora, o que falta no banco ativo é procurado nos outros
e copiado para ele.
"""
import asyncio

from app import bancos, conector_whatsapp as cw, database, robo_store


def test_chave_criada_num_banco_vale_quando_o_outro_vira_o_ativo(tmp_path, monkeypatch):
    conjunto = bancos.Conjunto([f"sqlite+aiosqlite:///{tmp_path / 'b1.db'}", f"sqlite+aiosqlite:///{tmp_path / 'b2.db'}"])
    monkeypatch.setattr(bancos, "CONJUNTO", conjunto)
    monkeypatch.setattr(robo_store, "AsyncSessionLocal", bancos.criar_fabrica_de_sessoes())
    monkeypatch.setattr(robo_store, "_sql_primeiro", lambda: True)
    monkeypatch.setattr(robo_store, "firestore_db", None)
    monkeypatch.setattr(robo_store, "_NAO_ACHOU", {})
    robo_store._CANAIS.clear()

    async def cenario():
        await conjunto.preparar(database._preparar_banco)
        b1, b2 = conjunto.fontes
        b1.marcar_fora("Your account or project has exceeded the quota")  # o principal cai: tudo vai para o 2
        canal = await robo_store.salvar_canal("u-reserva", "x@y", {"objetivo": "vender"})
        chave = await cw.criar_chave(canal)
        await robo_store.registrar_ativo("conector", canal["cw_hash"], "u-reserva", canal["gancho"])
        await robo_store.substituir_canal("u-reserva", canal)
        assert await cw.canal_da_chave(chave)

        b1.fora_ate = 0.0  # o principal volta, mas a chave só existe no 2
        robo_store._CANAIS.clear()
        achado = await cw.canal_da_chave(chave)
        assert achado and achado.get("objetivo") == "vender"
        assert (await robo_store.canal_do_usuario("u-reserva") or {}).get("cw_hash") == canal["cw_hash"]

        b2.marcar_fora("fora")  # foi copiado para o 1: sem o 2, continua valendo
        assert await cw.canal_da_chave(chave)
        assert await cw.canal_da_chave("lsc_" + "x" * 43) is None
        for f in conjunto.fontes:
            await f.engine.dispose()

    asyncio.run(cenario())
    robo_store._CANAIS.clear()
