"""Testes que rodam sem internet e sem chave. Uso: pytest -q"""

import numpy as np
import pytest

from app.a2ui import telas
from app.dados import carregar_precos
from app.llm.tarefas import Painel, numeros_nao_ancorados
from app.markowitz import otimizar

ATIVOS = ["PETR4", "VALE3", "ITUB4", "WEGE3", "BOVA11"]


@pytest.fixture(scope="module")
def resultado():
    return otimizar(carregar_precos().precos, ATIVOS, rf=0.1365, peso_max=0.40)


def test_pesos_somam_um_e_respeitam_teto(resultado):
    for c in (resultado.variancia_minima, resultado.maximo_sharpe):
        assert abs(sum(c.pesos.values()) - 1) < 1e-6
        assert max(c.pesos.values()) <= 0.40 + 1e-6


def test_variancia_minima_e_a_menos_volatil(resultado):
    assert resultado.variancia_minima.volatilidade <= resultado.maximo_sharpe.volatilidade + 1e-9
    menor_da_fronteira = min(p["vol"] for p in resultado.fronteira)
    assert resultado.variancia_minima.volatilidade <= menor_da_fronteira + 1e-3


def test_fronteira_cresce_em_retorno(resultado):
    rets = [p["ret"] for p in resultado.fronteira]
    assert np.all(np.diff(rets) >= -1e-6)


def test_mesma_entrada_mesma_saida():
    a = otimizar(carregar_precos().precos, ATIVOS, 0.1365)
    b = otimizar(carregar_precos().precos, ATIVOS, 0.1365)
    assert a.maximo_sharpe.pesos == b.maximo_sharpe.pesos


def test_checagem_de_numeros_pega_alucinacao():
    permitidos = [27.1, 22.8, 13.7]
    assert numeros_nao_ancorados("Retorno de 27,1% e risco de 22,8%.", permitidos) == []
    assert numeros_nao_ancorados("Retorno de 33,3% ao ano.", permitidos) == ["33,3%"]


def test_guarda_corpo_da_tela_livre(resultado):
    dados = telas.dados_resultado(resultado, "moderado", 50000, "texto", "rodapé", "http://x/csv")
    caminhos = set(telas.caminhos_para_o_llm(dados))

    def checar(comps):
        return telas.validar_painel(Painel.model_validate({"titulo_da_resposta": "t", "componentes": comps}), caminhos)

    assert checar([{"id": "root", "component": "Text", "variant": "body", "text": {"@path": "/carteira/vol_txt"}}]) is None
    assert "não existe" in checar([{"id": "root", "component": "Column", "children": ["fantasma"]}])
    assert "algarismos" in checar([{"id": "root", "component": "Text", "variant": "body", "text": "Rende 40% ao ano"}])
    assert "modelo de dados" in checar([{"id": "root", "component": "Text", "variant": "body",
                                         "text": {"@path": "/carteira/lucro_garantido"}}])
    with pytest.raises(Exception):  # componente fora do catálogo nem passa pelo Pydantic
        checar([{"id": "root", "component": "Iframe", "src": "http://site-qualquer"}])


def test_mensagens_a2ui_bem_formadas(resultado):
    dados = telas.dados_resultado(resultado, "moderado", 50000, "texto", "rodapé", "http://x/csv")
    for msg in [*telas.tela_perfil(ATIVOS, {}), *telas.tela_resultado(dados), *telas.tela_comparacao(resultado)]:
        assert msg["version"] == "1.0"
        corpo = msg["createSurface"]
        ids = [c["id"] for c in corpo["components"]]
        assert "root" in ids and len(ids) == len(set(ids))
        for c in corpo["components"]:
            for filho in c.get("children", []) + ([c["child"]] if "child" in c else []):
                assert filho in ids, f"{c['id']} aponta para {filho}"
