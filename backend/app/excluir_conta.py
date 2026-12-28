"""Apagar os dados de uma conta (dos dois modos), pedido pelo administrador.

O que sai: leads, buscas, pipeline, conversas, robô, WhatsApp ligado, sites (os links publicados param de abrir), propostas e contratos,
integrações, perfil e créditos. O que fica: os pedidos de compra (registro financeiro) e a anotação de quem excluiu e quando.
"""
from typing import Any, Dict, List

from sqlalchemy import delete

from app import bancos, database, espaco, nuvem_auth, robo_conexao, robo_store
from app.database import (DBCredito, DBCreditoHistorico, DBDocument, DBIntegration, DBLead, DBRobo, DBSearchHistory, DBSite,
                          DBUserProfile)

_TABELAS = (
    (DBLead, "owner_uid"), (DBSearchHistory, "owner_uid"), (DBSite, "owner_uid"), (DBDocument, "owner_uid"), (DBRobo, "uid"),
    (DBIntegration, "uid"), (DBCreditoHistorico, "uid"), (DBCredito, "uid"), (DBUserProfile, "uid"),
)


def espacos_da_conta(uid: str) -> List[str]:
    return [espaco.conta(uid)] + [espaco.do_modo(uid, m) for m in espaco.MODOS_COM_ESPACO_PROPRIO]


async def _desligar(chave: str) -> None:
    """Solta Meta e WhatsApp antes de apagar: sem isto o robô continuaria respondendo por uma conta que não existe mais."""
    canal = await robo_store.canal_do_usuario(chave)
    if canal:
        for tipo in ("facebook", "whatsapp"):
            try:
                await robo_conexao.desconectar(chave, tipo)
            except Exception as exc:
                print(f"Excluir conta: não desconectou {tipo}: {type(exc).__name__}")
    if chave in await robo_store.listar_nuvem():
        await robo_store.esquecer_nuvem(chave)
        await robo_store.marcar_nuvem_sair(chave)  # o serviço da nuvem encerra a sessão quando ler esta lista


def _apagar_do_firestore(db: Any, chaves: List[str]) -> None:
    for c in chaves:
        for col in ("sites_publicos", "robo_canais", "robo_ativos"):
            for doc in db.collection(col).where("uid", "==", c).stream():
                doc.reference.delete()
        db.recursive_delete(db.collection("users").document(c))


def _engines() -> List[Any]:
    if database.engine is not bancos.CONJUNTO.principal.engine:
        return [(1, database.engine)]  # engine trocado de fora (testes, scripts)
    ativo = bancos.CONJUNTO.escolher()
    return [(f.numero, f.engine) for f in sorted(bancos.CONJUNTO.fontes, key=lambda f: f is not ativo)]


async def apagar_dados(uid: str) -> Dict[str, Any]:
    """Apaga em todos os bancos. O banco em uso precisa responder (senão o erro sobe); os de reserva fora do ar viram aviso."""
    chaves = espacos_da_conta(uid)
    avisos: List[str] = []
    for c in chaves:
        await _desligar(c)
        await nuvem_auth.apagar(c)
        await nuvem_auth.apagar(c, "historico")
    from app.firebase_config import db
    if db is not None:
        try:
            _apagar_do_firestore(db, chaves)
        except Exception as exc:
            print(f"Excluir conta: Firestore falhou: {type(exc).__name__}: {str(exc)[:120]}")
            avisos.append("O banco antigo (Firestore) não respondeu e pode ter guardado uma cópia.")
    total = 0
    for i, (numero, engine) in enumerate(_engines()):
        try:
            async with engine.begin() as con:
                parcial = 0
                for tabela, coluna in _TABELAS:
                    r = await con.execute(delete(tabela).where(getattr(tabela, coluna).in_(chaves)))
                    parcial += max(0, r.rowcount or 0)
            total += parcial
        except Exception as exc:
            print(f"Excluir conta: banco {numero} falhou: {type(exc).__name__}: {str(exc)[:120]}")
            if i == 0:
                raise
            avisos.append(f"O banco de reserva {numero} está fora do ar e pode ter guardado uma cópia.")
    _esquecer_na_memoria(chaves)
    return {"registros": total, "avisos": avisos}


def _esquecer_na_memoria(chaves: List[str]) -> None:
    from app import pipeline_store, profile_store
    for c in chaves:
        profile_store._PERFIS.pop(c, None)
        robo_store._CANAIS.pop(c, None)
        pipeline_store._LISTA.pop(c, None)
