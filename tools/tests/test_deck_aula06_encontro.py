"""Deck do encontro de 16/12/2026 (aulas/aula06-encontro.html) e o exemplo que ele demonstra.

Os preços por milhão de tokens são os da API pública da OpenRouter, lidos em 15/12/2026
(referência 4 do deck). O teste não consulta a rede: trava a conta que o deck faz com eles,
na premissa do case de créditos (2.000 tokens de entrada e 800 de saída por chamada,
4.000 chamadas na turma), para que um preço trocado no slide não deixe a coluna errada.
"""
import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DECK = os.path.join(RAIZ, "aulas", "aula06-encontro.html")
EXEMPLO = os.path.join(RAIZ, "exemplos", "aula06-llm-a2ui")

ENTRADA, SAIDA, CHAMADAS = 2000, 800, 4000


def _deck():
    with open(DECK, encoding="utf-8") as fh:
        return fh.read()


def _num(texto):
    return float(texto.replace("US$", "").replace(".", "").replace(",", ".").strip())


def test_custo_da_turma_bate_com_o_preco_por_token():
    tabela = re.search(r'<section class="content-slide" id="custos">(.*?)</section>', _deck(), re.S).group(1)
    linhas = re.findall(r"<tr[^>]*><td>([a-z0-9./-]+)</td><td>([\d,]+)</td><td>([\d,]+)</td><td>(US\$ [\d.,]+)</td></tr>",
                        tabela)
    assert len(linhas) == 6
    for modelo, p_in, p_out, total in linhas:
        conta = CHAMADAS * (ENTRADA * _num(p_in) + SAIDA * _num(p_out)) / 1e6
        assert abs(conta - _num(total)) < 0.006, modelo


def test_titulo_do_slide_de_custos_cita_o_menor_e_o_maior_total():
    html = _deck()
    assert "custam de US$ 1,94 a US$ 192, conforme o modelo" in html
    assert "US$ 1,94</td>" in html and "US$ 192,00</td>" in html


def test_exemplo_citado_no_deck_existe():
    for parte in ("README.md", "backend/app/markowitz.py", "backend/app/llm/cliente.py",
                  "backend/app/llm/tarefas.py", "backend/app/a2ui/telas.py",
                  "frontend/src/a2ui/catalogo.tsx"):
        assert os.path.exists(os.path.join(EXEMPLO, parte)), parte
    assert "def numeros_nao_ancorados" in open(os.path.join(EXEMPLO, "backend/app/llm/tarefas.py"),
                                               encoding="utf-8").read()


def test_chave_do_llm_fica_fora_do_repositorio():
    assert os.path.exists(os.path.join(EXEMPLO, "backend", ".env.example"))
    assert not os.path.exists(os.path.join(EXEMPLO, "backend", ".env"))
    exemplo_env = open(os.path.join(EXEMPLO, "backend", ".env.example"), encoding="utf-8").read()
    assert re.search(r"^OPENROUTER_API_KEY=\s*$", exemplo_env, re.M)


def test_deck_sem_travessao():
    assert chr(0x2014) not in _deck()


def test_discussao_sobre_interfaces_vem_antes_do_protocolo():
    html = _deck()
    assert html.index('id="discussao-telas"') < html.index('id="tres-jeitos"') < html.index('id="a2ui-mensagens"')


def test_prints_da_demo_existem_e_tem_texto_alternativo():
    html = _deck()
    prints = re.findall(r'<img class="print-demo" src="\.\./assets/img/([^"]+)" alt="([^"]+)"', html)
    assert len(prints) == 4
    for arquivo, alt in prints:
        assert os.path.exists(os.path.join(RAIZ, "assets", "img", arquivo)), arquivo
        assert len(alt) >= 40, arquivo
