"""Prova em tela cheia (prova/index.html e prova/admin.html, ADR-020).

Roda no modo de ensaio (?prova-demo=1): a tela do aluno e o painel do professor,
no mesmo contexto do navegador, enxergam a mesma sala por localStorage, com as
regras do banco repetidas em assets/js/inteli-prova-dados.js. A tela cheia e o
foco são simulados (?prova-tela=simulada), porque o Chromium sem janela não
entra em tela cheia; os testes mudam os dois por window.IntelIProvaTeste.
"""
import os
import re
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import check_slides  # noqa: E402

sync_api = pytest.importorskip("playwright.sync_api")

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SQL = os.path.join(RAIZ, "exemplos", "prova-supabase", "prova.sql")
SESSAO = "ensaio"
ESQUECER = ("Object.keys(localStorage).filter(k => k.startsWith('inteli-prova-eu') || "
            "k.startsWith('inteli-prova-local')).forEach(k => localStorage.removeItem(k))")


@pytest.fixture
def sala():
    porta = check_slides.porta_livre()
    httpd = check_slides.servir(porta)
    with sync_api.sync_playwright() as p:
        navegador = p.chromium.launch()
        contexto = navegador.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
        erros = []
        contexto.on("weberror", lambda e: erros.append(str(e.error)))
        try:
            yield contexto, "http://127.0.0.1:%d" % porta, erros
        finally:
            navegador.close()
    httpd.shutdown()


def _admin(contexto, base, extra=""):
    page = contexto.new_page()
    page.on("dialog", lambda d: d.accept())
    page.goto("%s/prova/admin.html?s=%s&prova-demo=1&quiz-chave=teste%s" % (base, SESSAO, extra), wait_until="load")
    page.wait_for_selector(".pa-painel:not([hidden])")
    return page


def _aluno(contexto, base, nome, extra=""):
    page = contexto.new_page()
    page.goto("%s/prova/?s=%s&prova-demo=1&prova-tela=simulada%s" % (base, SESSAO, extra), wait_until="load")
    page.evaluate(ESQUECER)
    page.reload(wait_until="load")
    page.fill("#pv-nome", nome)
    page.click(".pv-entrar .pv-principal")
    return page


def _esperar(page, estado, timeout=8000):
    page.wait_for_function("e => document.querySelector('.pv').dataset.estado === e", arg=estado, timeout=timeout)


def _linha(admin, nome):
    return admin.locator(".pa-sala tbody tr", has_text=nome)


def _responder(aluno, texto_da_alternativa):
    aluno.locator(".pv-alternativa", has_text=texto_da_alternativa).click()


def _ir_para(aluno, titulo):
    """As objetivas saem embaralhadas: procura a questão pelo título."""
    for i in range(aluno.locator(".pv-mapa-item").count()):
        aluno.locator(".pv-mapa-item").nth(i).click()
        if titulo in aluno.inner_text(".pv-questao-titulo"):
            return
    raise AssertionError("questão não encontrada: " + titulo)


def test_play_abre_a_prova_de_quem_espera_em_tela_cheia(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    # Antes do play nenhuma questão existe na página do aluno.
    assert ana.locator(".pv-alternativa").count() == 0
    assert ana.inner_text(".pv-questao-corpo") == ""
    _linha(admin, "Ana Souza").wait_for()
    assert "tela cheia" in _linha(admin, "Ana Souza").inner_text()

    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    assert ana.locator(".pv-mapa-item").count() == 3
    ana.wait_for_selector(".pv-relogio", state="visible")
    admin.wait_for_function("document.querySelector('.pa-estado').textContent.includes('em andamento')")
    assert admin.is_hidden(".pa-iniciar")
    assert erros == []


def test_quem_esta_fora_da_tela_cheia_no_play_fica_no_portao(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    ana.evaluate("window.IntelIProvaTeste.sairDaTelaCheia()")  # antes do início não bloqueia
    admin.click(".pa-iniciar")
    _esperar(ana, "portao")
    assert ana.locator(".pv-alternativa").count() == 0
    assert _linha(admin, "Ana Souza").get_attribute("data-situacao") == "ativo"
    ana.click(".pv-portao .pv-entrar-cheia")
    _esperar(ana, "prova")
    assert erros == []


@pytest.mark.parametrize("acao,rotulo", [
    ("sairDaTelaCheia", "saiu da tela cheia"),
    ("perderFoco", "perdeu o foco"),
    ("ocultarAba", "aba oculta"),
])
def test_infracao_bloqueia_avisa_o_professor_e_so_ele_libera(sala, acao, rotulo):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    _ir_para(ana, "soma de uma lista")
    _responder(ana, "1.0")
    ana.wait_for_function("document.querySelector('.pv-salvo').textContent.includes('gravadas')")

    ana.evaluate("window.IntelIProvaTeste.%s()" % acao)
    _esperar(ana, "bloqueado")
    assert ana.is_hidden(".pv-prova")
    # Enquanto bloqueado, o banco recusa resposta nova.
    admin.wait_for_selector(".pa-alarme:not([hidden])")
    assert "Ana Souza" in admin.inner_text(".pa-alarme")
    assert rotulo in admin.inner_text(".pa-alarme")
    assert admin.title().startswith("(1) BLOQUEIO")
    assert _linha(admin, "Ana Souza").get_attribute("data-situacao") == "bloqueado"
    assert admin.inner_text('[data-ind="bloqueados"]') == "1"
    # O bloqueio não se desfaz sozinho.
    ana.wait_for_timeout(3500)
    assert ana.eval_on_selector(".pv", "e => e.dataset.estado") == "bloqueado"

    admin.click(".pa-alarme .pa-liberar")
    _esperar(ana, "portao")
    assert "liberada" in ana.inner_text(".pv-portao-titulo")
    admin.wait_for_selector(".pa-alarme", state="hidden")
    ana.click(".pv-portao .pv-entrar-cheia")
    _esperar(ana, "prova")
    # A resposta de antes do bloqueio continua marcada.
    _ir_para(ana, "soma de uma lista")
    assert ana.locator(".pv-alternativa[aria-checked=true]").inner_text().endswith("1.0")
    assert _linha(admin, "Ana Souza").locator("td").nth(4).inner_text() == "1"
    assert erros == []


def test_recarregar_a_pagina_com_a_prova_comecada_bloqueia(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    ana.reload(wait_until="load")
    _esperar(ana, "bloqueado")
    admin.wait_for_selector(".pa-alarme:not([hidden])")
    assert "recarregou a página" in admin.inner_text(".pa-alarme")
    assert erros == []


def test_entrega_correcao_e_nota_final(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    _ir_para(ana, "soma de uma lista")
    _responder(ana, "1.0")          # certa
    _ir_para(ana, "tamanho de uma lista")
    _responder(ana, "4")            # errada
    _ir_para(ana, "justificativa")
    ana.fill(".pv-texto", "Porque cada peso é a fração do patrimônio.")
    ana.wait_for_function("document.querySelectorAll('.pv-mapa-item[data-respondida=sim]').length === 3")
    ana.click(".pv-entregar")
    assert "Todas as questões têm resposta" in ana.inner_text(".pv-confirma-texto")
    ana.click(".pv-confirma-sim")
    _esperar(ana, "entregue")
    ana.wait_for_function("document.querySelector('.pv-entregue-texto').textContent.includes('estão gravadas')")
    admin.wait_for_function("document.querySelector('[data-ind=entregues]').textContent === '1'")

    admin.click('[data-aba="respostas"][role="tab"]')
    admin.wait_for_selector(".pa-notas tbody tr")
    linha = admin.inner_text(".pa-notas tbody tr")
    assert "1 de 2" in linha and "a corrigir" in linha and "parcial" in linha
    # O professor lê a resposta e a rubrica antes de dar a nota.
    assert "fração do patrimônio" in admin.inner_text(".pa-resposta-texto")
    assert "Rubrica de ensaio" in admin.inner_text(".pa-rubrica")
    admin.fill(".pa-resposta-nota input[type=number]", "0.8")
    admin.click(".pa-salvar-nota")
    admin.wait_for_function("document.querySelector('.pa-resposta-nota .pa-aviso').textContent === 'gravada'")
    admin.click(".pa-carregar")
    admin.wait_for_function("document.querySelector('.pa-notas tbody tr').textContent.includes('1,3')")
    assert "parcial" not in admin.inner_text(".pa-notas tbody tr")
    assert "[B 1]" in admin.inner_text(".pa-itens tbody")
    assert erros == []


def test_tempo_esgotado_entrega_sozinho_e_encerrar_fecha_a_sala(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base, "&prova-demo-min=0.05")
    ana = _aluno(contexto, base, "Ana Souza", "&prova-demo-min=0.05")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    _esperar(ana, "entregue", timeout=12000)
    assert "tempo acabou" in ana.inner_text(".pv-entregue-texto")
    admin.wait_for_function("document.querySelector('[data-ind=entregues]').textContent === '1'")
    admin.click(".pa-encerrar")
    admin.wait_for_function("document.querySelector('.pa-estado').textContent.includes('encerrada')")
    assert erros == []


def test_chave_errada_nao_abre_o_painel(sala):
    contexto, base, _ = sala
    page = contexto.new_page()
    page.goto("%s/prova/admin.html?s=%s&prova-demo=1&quiz-chave=errada" % (base, SESSAO), wait_until="load")
    page.wait_for_function("document.querySelector('.pa-chave .pv-erro').textContent.includes('inválida')")
    assert page.is_hidden(".pa-painel")


def test_sem_sessao_no_endereco(sala):
    contexto, base, _ = sala
    page = contexto.new_page()
    page.goto("%s/prova/?prova-demo=1" % base, wait_until="load")
    assert page.eval_on_selector(".pv", "e => e.dataset.estado") == "sem-sessao"


# ------------------------------------------------------------------ SQL

def _sql():
    with open(SQL, encoding="utf-8") as fh:
        return re.sub(r"--[^\n]*", "", fh.read()).lower()


def test_sql_so_cria_objetos_prova_e_nao_remove_nada():
    sql = _sql()
    tabelas = re.findall(r"create table if not exists (\w+)", sql)
    assert len(tabelas) == 7 and all(t.startswith("prova_") for t in tabelas)
    for nome in re.findall(r"create or replace function (\w+)", sql):
        assert nome.startswith("prova_"), nome
    for proibido in ("drop table", "truncate", "drop function", "delete from"):
        assert proibido not in sql


def test_sql_nenhuma_tabela_e_legivel_pela_chave_publica():
    sql = _sql()
    for tabela in re.findall(r"create table if not exists (\w+)", sql):
        assert "alter table %s enable row level security" % tabela in sql
    # Sem política nenhuma: leitura e escrita só pelas funções.
    assert "create policy" not in sql
    assert "grant select" not in sql and "grant all" not in sql


def test_sql_toda_funcao_do_professor_confere_a_chave():
    sql = _sql()
    corpos = re.findall(r"create or replace function (prova_admin_\w+)\(.*?\$\$(.*?)\$\$", sql, flags=re.S)
    assert len(corpos) == 7
    for nome, corpo in corpos:
        assert "if not quiz_chave_ok(p_chave) then raise exception" in corpo, nome


def test_questoes_e_gabarito_nao_entram_no_repositorio():
    sql = _sql()
    assert "insert into prova_questoes" not in sql and "insert into prova_gabarito" not in sql
    for pasta, _, arquivos in os.walk(RAIZ):
        if any(p in pasta for p in (".git", ".venv", "node_modules", "__pycache__")):
            continue
        for nome in arquivos:
            if not nome.endswith((".html", ".js", ".sql", ".md", ".json", ".py")) or nome == "test_prova.py":
                continue
            with open(os.path.join(pasta, nome), encoding="utf-8", errors="ignore") as fh:
                texto = fh.read().lower()
            assert "insert into prova_gabarito" not in texto, nome
