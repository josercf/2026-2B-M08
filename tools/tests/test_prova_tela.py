"""Tela compartilhada da prova (ADR-022): captura no aluno, miniaturas e vídeo no painel.

Roda no modo de ensaio, como tools/tests/test_prova.py. A captura é simulada por
um canvas (?prova-tela=simulada), porque o Chromium sem janela não tem tela para
compartilhar; ?prova-captura=recusada repete o aluno que nega a permissão.
"""
import json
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
        # Sem o mDNS, as duas páginas do teste trocam o endereço local direto.
        navegador = p.chromium.launch(args=["--disable-features=WebRtcHideLocalIpsWithMdns"])
        contexto = navegador.new_context(viewport={"width": 1366, "height": 768}, reduced_motion="reduce")
        erros = []
        contexto.on("weberror", lambda e: erros.append(str(e.error)))
        try:
            yield contexto, "http://127.0.0.1:%d" % porta, erros
        finally:
            navegador.close()
    httpd.shutdown()


def _admin(contexto, base):
    page = contexto.new_page()
    page.on("dialog", lambda d: d.accept())
    page.goto("%s/prova/admin.html?s=%s&prova-demo=1&quiz-chave=teste" % (base, SESSAO), wait_until="load")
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


def _indicador(admin, nome, valor):
    admin.wait_for_function("([n, v]) => document.querySelector('[data-ind=\"' + n + '\"]').textContent === v",
                            arg=[nome, valor], timeout=10000)


def test_miniatura_da_tela_do_aluno_chega_ao_painel(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    assert "compartilhada com o professor" in ana.inner_text(".pv-esperar .pv-captura-estado")
    assert ana.is_hidden(".pv-esperar .pv-compartilhar")

    admin.click('[data-aba="telas"]')
    admin.wait_for_selector('.pa-telas li[data-tela="sim"] img[src^="data:image/jpeg;base64,"]', timeout=15000)
    assert "Ana Souza" in admin.inner_text(".pa-telas li")
    assert "1 de 1 compartilhando" in admin.inner_text(".pa-telas-resumo")
    _indicador(admin, "sem-tela", "0")
    assert erros == []


def test_quem_recusa_o_compartilhamento_entra_e_aparece_sem_tela(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza", "&prova-captura=recusada")
    _esperar(ana, "esperar")
    assert "não está compartilhada" in ana.inner_text(".pv-esperar .pv-captura-estado")
    assert ana.is_visible(".pv-esperar .pv-compartilhar")
    _indicador(admin, "sem-tela", "1")
    admin.wait_for_function("document.querySelector('.pa-sala tbody').textContent.includes('sem tela compartilhada')")
    admin.click('[data-aba="telas"]')
    admin.wait_for_selector('.pa-telas li[data-tela="nao"]')
    assert admin.locator(".pa-telas li button").is_disabled()

    # A falta da tela não impede a prova.
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    assert erros == []


def test_parar_de_compartilhar_durante_a_prova_bloqueia(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")

    ana.evaluate("window.IntelIProvaTeste.pararDeCompartilhar()")
    _esperar(ana, "bloqueado")
    assert "compartilhamento da tela foi interrompido" in ana.inner_text(".pv-bloqueado-motivo")
    admin.wait_for_selector(".pa-alarme:not([hidden])")
    assert "parou de compartilhar a tela" in admin.inner_text(".pa-alarme-lista")

    admin.click(".pa-alarme .pa-liberar")
    _esperar(ana, "portao")
    assert ana.is_visible(".pv-portao .pv-compartilhar")
    ana.click(".pv-portao .pv-compartilhar")
    ana.wait_for_function("document.querySelector('.pv').dataset.captura === 'sim'")
    ana.click(".pv-portao .pv-entrar-cheia")
    _esperar(ana, "prova")
    _indicador(admin, "sem-tela", "0")
    assert erros == []


def test_observar_um_aluno_traz_imagem_maior_e_video_ao_vivo(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click('[data-aba="telas"]')
    admin.wait_for_selector('.pa-telas li[data-tela="sim"] img[src^="data:image/jpeg;base64,"]', timeout=15000)
    assert admin.evaluate("document.querySelector('.pa-telas img').naturalWidth") == 560

    admin.click(".pa-telas li button")
    admin.wait_for_selector(".pa-vivo:not([hidden])")
    assert admin.inner_text(".pa-vivo-nome") == "Ana Souza"
    # A observação pede imagens na largura maior (a captura de ensaio tem 640).
    admin.wait_for_function("document.querySelector('.pa-telas img').naturalWidth === 640", timeout=15000)
    # O vídeo ao vivo conecta por WebRTC entre as duas páginas.
    admin.wait_for_function("document.querySelector('.pa').dataset.vivo === 'connected'", timeout=25000)
    admin.wait_for_function("document.querySelector('.pa-vivo-video').videoWidth > 0", timeout=10000)
    assert admin.is_visible(".pa-vivo-video") and "Vídeo ao vivo" in admin.inner_text(".pa-vivo-estado")

    admin.click(".pa-vivo-fechar")
    assert admin.is_hidden(".pa-vivo")
    # Fechada a observação, a imagem volta ao tamanho de miniatura.
    admin.wait_for_function("document.querySelector('.pa-telas img').naturalWidth === 560", timeout=40000)
    assert erros == []


def test_entrega_e_encerramento_apagam_as_imagens(sala):
    contexto, base, erros = sala
    admin = _admin(contexto, base)
    ana = _aluno(contexto, base, "Ana Souza")
    _esperar(ana, "esperar")
    admin.click('[data-aba="telas"]')
    admin.wait_for_selector('.pa-telas li[data-tela="sim"] img[src^="data:image/jpeg;base64,"]', timeout=15000)
    admin.click(".pa-iniciar")
    _esperar(ana, "prova")
    admin.click(".pa-encerrar")
    _esperar(ana, "entregue")
    assert ana.evaluate("document.querySelector('.pv').dataset.captura") in ("nao", "sim")
    assert ana.locator("video.pv-captura").count() == 0  # a captura foi desligada
    admin.wait_for_function("document.querySelector('.pa-telas-resumo').textContent.includes('foram apagadas')", timeout=10000)
    admin.wait_for_function(
        "Object.keys(JSON.parse(localStorage.getItem('inteli-prova-demo')).telas || {}).length === 0", timeout=10000)
    assert erros == []


def _sql():
    with open(SQL, encoding="utf-8") as fh:
        return re.sub(r"--[^\n]*", "", fh.read()).lower()


def test_sql_das_telas_limita_a_imagem_e_fecha_com_a_sessao():
    sql = _sql()
    corpos = dict(re.findall(r"create or replace function (prova_\w*tela\w*)\(.*?\$\$(.*?)\$\$", sql, flags=re.S))
    assert set(corpos) == {"prova_tela_enviar", "prova_tela_sinal", "prova_admin_telas",
                           "prova_admin_tela_pedir", "prova_admin_tela_sinal"}
    for nome in ("prova_tela_enviar", "prova_tela_sinal"):
        assert "raise exception 'captura fechada'" in corpos[nome], nome
    assert "char_length(p_imagem) > 500000" in corpos["prova_tela_enviar"]
    assert "data:image/jpeg;base64,%" in corpos["prova_tela_enviar"]
    # Só a última imagem de cada participante fica no banco.
    assert "on conflict (participante) do update set imagem = excluded.imagem" in corpos["prova_tela_enviar"]
    assert "delete from prova_telas" in corpos["prova_admin_telas"]
    for nome in ("prova_admin_telas", "prova_admin_tela_pedir", "prova_admin_tela_sinal"):
        assert "if not quiz_chave_ok(p_chave) then raise exception" in corpos[nome], nome
