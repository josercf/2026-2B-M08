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


# ---------------------------------------------------------- comprovante

def _entregar_tudo(contexto, base):
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    _ir_para(ana, "soma de uma lista")
    _responder(ana, "1.0")
    _ir_para(ana, "justificativa")
    ana.fill(".pv-texto", "Porque cada peso é a fração do patrimônio: ação, não opinião.")
    ana.wait_for_function("document.querySelectorAll('.pv-mapa-item[data-respondida=sim]').length === 2")
    ana.click(".pv-entregar")
    ana.click(".pv-confirma-sim")
    _esperar(ana, "entregue")
    ana.wait_for_selector(".pv-comprovante:not([hidden])")
    return admin, ana


def test_comprovante_em_pdf_traz_respostas_sha256_e_assinatura(sala, tmp_path):
    import hashlib

    contexto, base, erros = sala
    admin, ana = _entregar_tudo(contexto, base)
    codigo = ana.inner_text(".pv-comprovante-codigo")
    sha = ana.inner_text(".pv-comprovante-hash")
    assert re.fullmatch(r"([0-9A-F]{4}-){4}[0-9A-F]{4}", codigo)

    with ana.expect_download() as espera:
        ana.click(".pv-baixar")
    destino = tmp_path / "comprovante.pdf"
    espera.value.save_as(str(destino))
    bruto = destino.read_bytes()
    assert bruto.startswith(b"%PDF-1.4") and bruto.rstrip().endswith(b"%%EOF")
    assert max(bruto) < 128  # arquivo todo em ASCII: os deslocamentos do xref valem
    pdf = bruto.decode("ascii")
    # Cada deslocamento do xref aponta para o começo do objeto de mesmo número.
    inicio = int(re.search(r"startxref\n(\d+)", pdf).group(1))
    assert pdf[inicio:inicio + 4] == "xref"
    entradas = re.findall(r"(\d{10}) 00000 n ", pdf[inicio:])
    for numero, posicao in enumerate(entradas, start=1):
        assert pdf[int(posicao):].startswith("%d 0 obj" % numero), numero
    comprimento, fluxo = re.search(r"/Length (\d+) >>\nstream\n(.*?)endstream", pdf, re.S).groups()
    assert int(comprimento) == len(fluxo)

    texto = re.sub(r"\\(\d{3})", lambda m: chr(int(m.group(1), 8)), pdf)
    assert "COMPROVANTE DE RESPOSTAS" in texto and "Ana Souza" in texto
    assert sha in texto and codigo in texto
    assert "ação, não opinião" in texto                    # acentuação em WinAnsi
    assert "verificar.html?c=" + codigo.replace("-", "") in texto
    # O PDF não reproduz enunciado nem alternativa.
    assert "Assinale" not in texto and "print(sum(pesos))" not in texto

    # O SHA-256 é o da linha de respostas, e a linha traz a letra de registro e o hash do texto.
    linha = re.search(r"\((1:[A-D-];2:[A-D-];3:[0-9a-f]{64})\) Tj", texto)
    discursiva = hashlib.sha256("Porque cada peso é a fração do patrimônio: ação, não opinião.".encode()).hexdigest()
    assert linha and linha.group(1) == "1:B;2:-;3:" + discursiva
    assert hashlib.sha256(linha.group(1).encode()).hexdigest() == sha
    assert erros == []


def test_verificacao_publica_confere_e_some_quando_a_prova_e_reaberta(sala):
    contexto, base, erros = sala
    admin, ana = _entregar_tudo(contexto, base)
    codigo = ana.inner_text(".pv-comprovante-codigo")
    ver = contexto.new_page()
    ver.goto("%s/prova/verificar.html?prova-demo=1&c=%s" % (base, codigo.replace("-", "")), wait_until="load")
    ver.wait_for_selector(".pv-ver-resultado:not([hidden])")
    assert ver.get_attribute(".pv-ver-veredito", "data-confere") == "sim"
    assert "Ana Souza" in ver.inner_text(".pv-ver-resultado")
    ver.fill("#pv-linha", "1:A;2:-;3:-")
    ver.click(".pv-ver-linha button")
    ver.wait_for_function("document.querySelector('.pv-ver-local').textContent.startsWith('Não confere')")

    # O painel mostra o código, e reabrir a prova invalida o comprovante.
    admin.click('[data-aba="respostas"][role="tab"]')
    admin.wait_for_selector(".pa-notas tbody tr")
    assert codigo.replace("-", "") in admin.inner_text(".pa-notas tbody tr")
    admin.click('[data-aba="sala"][role="tab"]')
    _linha(admin, "Ana Souza").locator(".pa-liberar").click()
    admin.wait_for_function("document.querySelector('.pa-sala tbody tr').dataset.situacao === 'ativo'")
    ver.click(".pv-ver-form button")
    ver.wait_for_function("document.querySelector('.pv-ver-form .pv-erro').textContent.includes('não encontrado')")
    assert erros == []


def test_segredo_do_selo_nasce_no_banco_e_nao_e_lido_por_funcao_publica():
    sql = _sql()
    assert "encode(gen_random_bytes(32), 'hex')" in sql
    assert "revoke execute on function prova_assinar" in sql and "revoke execute on function prova_selar" in sql
    for corpo in re.findall(r"returns jsonb.*?\$\$(.*?)\$\$", sql, flags=re.S):
        assert "prova_segredo" not in corpo and "chave from" not in corpo


# ------------------------------------------------------------------ SQL

def _sql():
    with open(SQL, encoding="utf-8") as fh:
        return re.sub(r"--[^\n]*", "", fh.read()).lower()


def test_sql_so_cria_objetos_prova_e_nao_remove_nada():
    sql = _sql()
    tabelas = re.findall(r"create table if not exists (\w+)", sql)
    assert len(tabelas) == 10 and all(t.startswith("prova_") for t in tabelas)
    for nome in re.findall(r"create or replace function (\w+)", sql):
        assert nome.startswith("prova_"), nome
    for proibido in ("drop table", "truncate", "drop function"):
        assert proibido not in sql
    # As remoções de linha: o selo, quando o professor reabre a prova do aluno, e as
    # imagens de tela, quando a sessão encerra.
    assert re.findall(r"delete from (\w+)", sql) == ["prova_comprovantes", "prova_telas"]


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
    # Dez funções, e três delas (encerrar, liberar e respostas) têm segunda versão, com o selo.
    assert len(corpos) == 13 and len({nome for nome, _ in corpos}) == 10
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


def test_embaralhamento_usa_o_nome_do_aluno_como_chave(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    # Maiúsculas, acentos e espaços repetidos não mudam a chave; outro nome ou outra sessão mudam.
    assert ana.evaluate("""() => { const c = IntelIProvaConteudo.chaveDoAluno;
        return [c('  ANA   Souza ', 's') === c('ana souza', 's'), c('José Luís', 's') === c('jose luis', 's'),
                c('Ana Souza', 's') !== c('Ana Sousa', 's'), c('Ana Souza', 's') !== c('Ana Souza', 't')]; }""") == [True] * 4
    # A tela segue a ordem que a chave do nome produz, e não a do identificador do participante.
    esperada = ana.evaluate("""() => { const c = IntelIProvaConteudo;
        return c.embaralhar([1, 2], c.chaveDoAluno('Ana Souza', '%s') + ':ordem'); }""" % SESSAO)
    titulos = {1: "soma de uma lista", 2: "tamanho de uma lista"}
    for posicao, ordem in enumerate(esperada):
        ana.locator(".pv-mapa-item").nth(posicao).click()
        assert titulos[ordem] in ana.inner_text(".pv-questao-titulo")
        letras = ana.evaluate("""(o) => { const c = IntelIProvaConteudo;
            return c.embaralhar([0, 1, 2, 3], c.chaveDoAluno('Ana Souza', '%s') + ':alt:' + o); }""" % SESSAO, ordem)
        textos = {1: ["0.5", "1.0", "3", "[0.5, 0.3, 0.2]"], 2: ["0", "1", "2", "4"]}[ordem]
        na_tela = [t.strip() for t in ana.locator(".pv-alternativa-texto").all_inner_texts()]
        assert na_tela == [textos[i] for i in letras]
    assert erros == []
