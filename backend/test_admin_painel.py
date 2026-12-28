"""Painel do administrador: so admin entra; ve pipeline e pesquisas de outro usuario; libera creditos infinitos."""
import pytest

from app import admin_painel, credit_system as cs, pipeline_store
from app.config import settings
from test_creditos_sql import sql_principal  # noqa: F401
from test_robo import rodar  # noqa: F401


@pytest.fixture
def admin(monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "alice@example.com")
    monkeypatch.setattr(admin_painel, "_listar_contas", lambda: [
        {"uid": "bia", "email": "bia@x.com", "nome": "Bia", "criado_em": "", "ultimo_acesso": "2026-10-01T00:00:00+00:00", "admin": False}])


def test_quem_nao_e_admin_leva_403(client, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "outro@x.com")
    assert client.get("/api/admin/usuarios").status_code == 403
    assert client.get("/api/admin/usuarios/bia/pipeline").status_code == 403
    assert client.post("/api/admin/usuarios/bia/ilimitado", json={"ativo": True}).status_code == 403


def test_lista_usuarios_com_o_estado_dos_creditos(client, admin):
    [u] = client.get("/api/admin/usuarios").json()
    assert u["email"] == "bia@x.com" and u["ilimitado"] is False


def test_ve_o_pipeline_do_outro_usuario(client, admin, rodar):
    rodar(pipeline_store.registrar, "bia", {"id": "l1", "name": "Padaria", "phone": "14999990000"})
    itens = client.get("/api/admin/usuarios/bia/pipeline").json()["itens"]
    assert [i.get("lead_id") or i.get("id") for i in itens] and len(itens) == 1
    assert client.get("/api/admin/usuarios/zeca/pipeline").json()["itens"] == []


def test_liberar_creditos_infinitos_e_retirar(client, admin, rodar):
    assert rodar(cs.check_and_deduct_credits, "bia", 5) == 45
    assert client.post("/api/admin/usuarios/bia/ilimitado", json={"ativo": True}).json()["ilimitado"] is True
    assert rodar(cs.check_and_deduct_credits, "bia", 999) == cs.UNLIMITED
    assert client.get("/api/admin/usuarios").json()[0]["ilimitado"] is True
    client.post("/api/admin/usuarios/bia/ilimitado", json={"ativo": False})
    assert rodar(cs.check_and_deduct_credits, "bia", 5) == 40


# ---- acesso total (creditos infinitos e todos os recursos) sem ser admin
def test_acesso_total_nao_e_admin(client, monkeypatch, rodar):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "dono@x.com")
    monkeypatch.setattr(settings, "ILIMITADOS_EMAILS", "alice@example.com")
    assert cs.acesso_total("alice@example.com") is True and cs.is_admin("alice@example.com") is False
    assert cs.acesso_total("Alice@Example.com ") is True            # maiusculas e espacos nao importam
    assert cs.acesso_total("outro@x.com") is False and cs.acesso_total("dono@x.com") is True  # o admin continua com tudo
    # creditos: nunca cobra
    assert rodar(cs.check_and_deduct_credits, "alice", 10_000, "alice@example.com") == cs.UNLIMITED
    saldo = rodar(cs.get_user_balance, "alice", "alice@example.com")
    assert saldo["credits"] == cs.UNLIMITED and saldo["is_admin"] is False
    # recursos do plano maximo, mas sem a marca de admin que abre o painel
    plano = client.get("/api/plan").json()
    assert plano["plan_id"] == "agencia" and plano["admin"] is False
    # painel de administracao e dados de outros usuarios: bloqueados
    assert client.get("/api/admin/usuarios").status_code == 403
    assert client.get("/api/admin/usuarios/bia/pipeline").status_code == 403
    assert client.post("/api/admin/usuarios/bia/ilimitado", json={"ativo": True}).status_code == 403
    # sites sem limite de vagas
    assert client.get("/api/sites/quota").json()["ilimitado"] is True


def test_sem_acesso_total_o_plano_continua_sendo_o_da_conta(client, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "")
    monkeypatch.setattr(settings, "ILIMITADOS_EMAILS", "outra@x.com")
    assert client.get("/api/plan").json()["plan_id"] != "agencia"
    assert client.get("/api/sites/quota").json()["ilimitado"] is False


def test_admin_ve_de_onde_vieram_os_creditos_do_usuario(client, admin, rodar):
    rodar(cs.add_credits, "bia", 500, "Compra: pro")
    r = client.get("/api/admin/usuarios/bia/creditos")
    assert r.status_code == 200
    j = r.json()
    assert j["creditos"] >= 500 and "50 créditos" in j["como_funciona"]
    assert any("Compra: pro" in h["description"] for h in j["historico"]) or j["historico"] == []
    assert j["ilimitado"] is False


def test_creditos_de_outro_usuario_so_para_admin(client, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "outro@x.com")
    assert client.get("/api/admin/usuarios/bia/creditos").status_code == 403


def test_lista_extra_soma_com_a_principal_e_tambem_nao_e_admin(monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "dono@x.com")
    monkeypatch.setattr(settings, "ILIMITADOS_EMAILS", "alice@example.com")
    monkeypatch.setattr(settings, "ILIMITADOS_EXTRAS", "Thais@Example.com")
    assert cs.acesso_total("thais@example.com") is True and cs.is_admin("thais@example.com") is False
    assert cs.acesso_total("alice@example.com") is True               # a lista principal continua valendo
    assert cs.acesso_total("outra@x.com") is False


# ---- criar e excluir contas
class _Contas:
    """O Firebase de mentira: guarda as contas e a ordem do que foi pedido."""

    def __init__(self, monkeypatch):
        from types import SimpleNamespace
        self.contas = {"alice": "alice@example.com", "bia": "bia@x.com", "chefe": "chefe@x.com", "caio": "caio@x.com"}
        self.passos = []
        fb = admin_painel.fb_auth

        def ler(uid):
            if uid not in self.contas:
                raise fb.UserNotFoundError("não existe")
            return SimpleNamespace(uid=uid, email=self.contas[uid])

        def criar(email, display_name, password):
            if email in self.contas.values():
                raise fb.EmailAlreadyExistsError("já existe", None, None)
            assert len(password) >= 32
            self.contas["novo"] = email
            return SimpleNamespace(uid="novo")

        monkeypatch.setattr(fb, "get_user", ler)
        monkeypatch.setattr(fb, "create_user", criar)
        monkeypatch.setattr(fb, "generate_password_reset_link", lambda e: f"https://x.test/acao?mode=resetPassword&lang=en&e={e}")
        monkeypatch.setattr(fb, "update_user", lambda uid, disabled: self.passos.append("trancou"))
        monkeypatch.setattr(fb, "revoke_refresh_tokens", lambda uid: self.passos.append("revogou"))
        monkeypatch.setattr(fb, "delete_user", lambda uid: (self.passos.append("apagou"), self.contas.pop(uid)))


@pytest.fixture
def contas(monkeypatch, admin):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "alice@example.com,chefe@x.com")
    return _Contas(monkeypatch)


def test_criar_conta_devolve_o_link_e_nunca_a_senha(client, contas):
    r = client.post("/api/admin/usuarios", json={"email": " Novo@X.com ", "nome": "Novo"})
    assert r.status_code == 200
    j = r.json()
    assert j["usuario"]["email"] == "novo@x.com" and "lang=pt-BR" in j["link"] and "senha" not in r.text and "password" not in r.text.replace("resetPassword", "")
    assert client.post("/api/admin/usuarios", json={"email": "bia@x.com"}).status_code == 409
    assert client.post("/api/admin/usuarios", json={"email": "sem-arroba"}).status_code == 422
    assert "bia@x.com" in client.post("/api/admin/usuarios/bia/link-senha").json()["link"]


def test_excluir_apaga_os_dois_modos_e_nao_toca_nos_outros(client, contas, rodar):
    from sqlalchemy import func, select
    from app import database as d, excluir_conta, robo_store
    donos = ("bia", "bia~empresa", "caio", "bia2")

    async def semear():
        async with d.AsyncSessionLocal() as s:
            for u in donos:
                s.add_all([d.DBLead(id=f"{u}::l", owner_uid=u), d.DBSearchHistory(id=f"h{u}", owner_uid=u), d.DBSite(id=f"s{u}", owner_uid=u),
                           d.DBDocument(id=f"d{u}", owner_uid=u), d.DBIntegration(uid=u, data={}), d.DBUserProfile(uid=u, data={}),
                           d.DBCredito(uid=u, credits=5), d.DBCreditoHistorico(id=f"c{u}", uid=u), d.DBOrder(id=f"o{u}", owner_uid=u)])
            await s.commit()
        for u in donos:
            await pipeline_store.registrar(u, {"id": "l1", "name": "Padaria", "phone": "14999990000"})
        await robo_store.salvar_canal("bia", "bia@x.com", {"instrucoes": "oi"})
        await robo_store.registrar_nuvem("bia", "g1")
        await robo_store.registrar_nuvem("caio", "g2")

    async def contar(u):
        async with d.AsyncSessionLocal() as s:
            return {t.__tablename__: (await s.execute(select(func.count()).select_from(t).where(getattr(t, c) == u))).scalar()
                    for t, c in (*excluir_conta._TABELAS, (d.DBOrder, "owner_uid"))}

    rodar(semear)
    antes = {u: rodar(contar, u) for u in donos}
    assert all(antes["bia"].values()) and all(antes["bia~empresa"].values())
    r = client.post("/api/admin/usuarios/bia/excluir", json={"confirmar": "BIA@x.com "})
    assert r.status_code == 200 and r.json()["registros"] >= 18 and r.json()["avisos"] == []
    assert contas.passos == ["trancou", "revogou", "apagou"] and "bia" not in contas.contas
    for u in ("bia", "bia~empresa"):
        depois = rodar(contar, u)
        assert depois.pop("orders") == 1 and not any(depois.values()), depois
    for u in ("caio", "bia2"):
        assert rodar(contar, u) == antes[u]
    assert rodar(robo_store.listar_nuvem) == {"caio": "g2"} and rodar(robo_store.listar_nuvem_sair) == ["bia"]
    assert rodar(robo_store._sql_get, "conta_excluida:bia")["por"] == "alice@example.com"
    assert client.post("/api/admin/usuarios/bia/excluir", json={"confirmar": "bia@x.com"}).status_code == 404


def test_excluir_exige_o_email_certo_e_protege_administradores(client, contas):
    for uid, texto, codigo in (("bia", "", 422), ("bia", "caio@x.com", 422), ("alice", "alice@example.com", 403), ("chefe", "chefe@x.com", 403)):
        assert client.post(f"/api/admin/usuarios/{uid}/excluir", json={"confirmar": texto}).status_code == codigo
    assert contas.passos == [] and len(contas.contas) == 4


def test_se_o_banco_falha_o_login_continua_para_tentar_de_novo(client, contas, monkeypatch):
    from app import excluir_conta

    async def quebra(uid):
        raise RuntimeError("banco fora")
    monkeypatch.setattr(excluir_conta, "apagar_dados", quebra)
    assert client.post("/api/admin/usuarios/bia/excluir", json={"confirmar": "bia@x.com"}).status_code == 503
    assert "bia" in contas.contas and "apagou" not in contas.passos


def test_criar_e_excluir_so_para_admin(client, contas, monkeypatch):
    monkeypatch.setattr(settings, "ADMIN_EMAILS", "outro@x.com")
    assert client.post("/api/admin/usuarios", json={"email": "z@x.com"}).status_code == 403
    assert client.post("/api/admin/usuarios/bia/link-senha").status_code == 403
    assert client.post("/api/admin/usuarios/bia/excluir", json={"confirmar": "bia@x.com"}).status_code == 403
    assert contas.passos == []
