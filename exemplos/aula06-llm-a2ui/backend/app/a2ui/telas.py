"""As telas que o agente sabe mostrar.

Padrão usado aqui: o agente ESCOLHE a tela e o Python a MONTA a partir de um molde
(o A2UI chama isso de "macro"). Os números entram pelo modelo de dados, nunca
digitados pelo LLM. É o jeito mais seguro de usar UI generativa.

Há também a tela livre (tela_livre), em que o próprio LLM escreve os componentes.
Ela passa por validar_painel antes de chegar ao navegador.
"""

from __future__ import annotations

from ..markowitz import Carteira, ResultadoOtimizacao
from .mensagens import (botao_evento, botao_local, cartao, coluna, criar_superficie, ligar, linha, texto)

PERFIS = ["conservador", "moderado", "arrojado"]
NOME_PERFIL = {"conservador": "conservadora", "moderado": "moderada", "arrojado": "arrojada"}


def pct(x: float, casas: int = 1) -> str:
    return f"{x * 100:.{casas}f}%".replace(".", ",")


def reais(x: float) -> str:
    return "R$ " + f"{x:,.0f}".replace(",", ".")


# --------------------------------------------------------------- tela 1: formulário de perfil

def tela_perfil(universo: list[str], empresas: dict[str, str]) -> list[dict]:
    """Formulário. Os campos fazem ligação de mão dupla com o modelo de dados:
    o usuário digita, o dado muda no navegador, e só o clique no botão manda tudo ao agente."""
    componentes = [
        cartao("root", "form"),
        coluna("form", ["titulo", "sub", "perfil", "ativos", "horizonte", "valor", "enviar"]),
        texto("titulo", "## Qual é o seu objetivo?"),
        texto("sub", "Descreva no campo acima com suas palavras ou ajuste aqui. Você confere tudo antes de calcular.",
              "caption"),
        {"id": "perfil", "component": "ChoicePicker", "label": "Quanto risco você aceita?",
         "variant": "mutuallyExclusive", "displayStyle": "chips",
         "options": [{"label": p.capitalize(), "value": p} for p in PERFIS], "value": ligar("/perfil")},
        {"id": "ativos", "component": "ChoicePicker", "label": "Em quais ativos quer investir? (pelo menos 2)",
         "variant": "multipleSelection", "displayStyle": "chips",
         "options": [{"label": f"{t} · {empresas.get(t, t)}", "value": t} for t in universo],
         "value": ligar("/ativos")},
        {"id": "horizonte", "component": "Slider", "label": "Por quantos anos pretende deixar o dinheiro?", "min": 1, "max": 20,
         "steps": 19, "value": ligar("/horizonte_anos")},
        {"id": "valor", "component": "TextField", "label": "Quanto quer investir (R$)", "variant": "number",
         "value": ligar("/valor")},
        texto("enviar_rotulo", "Calcular minha carteira"),
        botao_evento(
            "enviar", "enviar_rotulo", "otimizar_carteira", variante="primary",
            mensagem="Otimizar a carteira com os dados do formulário",
            contexto={"perfil": ligar("/perfil"), "ativos": ligar("/ativos"),
                      "horizonte_anos": ligar("/horizonte_anos"), "valor": ligar("/valor")},
        ),
    ]
    dados = {"perfil": ["moderado"], "ativos": ["PETR4", "VALE3", "ITUB4", "WEGE3", "BOVA11"],
             "horizonte_anos": 5, "valor": "50000"}
    return [criar_superficie("perfil", componentes, dados)]


# --------------------------------------------------------------- tela 2: resultado

def dados_resultado(res: ResultadoOtimizacao, perfil: str, valor: float, interpretacao_md: str,
                    rodape: str, link_csv: str) -> dict:
    c = res.carteira_do_perfil(perfil)
    pesos = sorted(c.pesos.items(), key=lambda kv: -kv[1])
    top2 = sum(p for _, p in pesos[:2])
    return {
        "perfil": perfil,
        "titulo": f"## Sua carteira {NOME_PERFIL[perfil]}\n{c.nome}, calculada com dados históricos",
        "carteira": {
            "nome": c.nome,
            "retorno_txt": pct(c.retorno) + " a.a.",
            "vol_txt": pct(c.volatilidade) + " a.a.",
            "sharpe_txt": f"{c.sharpe:.2f}".replace(".", ","),
            "cdi_txt": pct(res.taxa_livre_risco) + " a.a.",
            "barras_pesos": [{"rotulo": f"{t}  ·  {reais(p * valor)}", "valor": round(p, 4)} for t, p in pesos],
            "frase_concentracao": f"Os dois maiores pesos somam {pct(top2)} da carteira.",
        },
        "grafico": {
            "fronteira": res.fronteira,
            "nuvem": res.nuvem[:800],
            "destaques": [
                {"rotulo": "Conservadora", "vol": round(res.variancia_minima.volatilidade, 4),
                 "ret": round(res.variancia_minima.retorno, 4), "perfil": "conservador"},
                {"rotulo": "Moderada", "vol": round(res.maximo_sharpe.volatilidade, 4),
                 "ret": round(res.maximo_sharpe.retorno, 4), "perfil": "moderado"},
                {"rotulo": "Arrojada", "vol": round(res.arrojada.volatilidade, 4),
                 "ret": round(res.arrojada.retorno, 4), "perfil": "arrojado"},
            ],
            "selecionada": perfil,
        },
        "ativos": {a: {"retorno_txt": pct(res.retorno_ativos[a]) + " a.a.",
                       "vol_txt": pct(res.vol_ativos[a]) + " a.a."} for a in res.ativos},
        "ativos_barras_vol": [{"rotulo": a, "valor": res.vol_ativos[a]} for a in res.ativos],
        "ativos_barras_retorno": [{"rotulo": a, "valor": res.retorno_ativos[a]} for a in res.ativos],
        "interpretacao_md": interpretacao_md,
        "rodape": rodape,
        "links": {"csv": link_csv},
    }


def _kpi(id_: str, rotulo: str, caminho: str) -> list[dict]:
    return [cartao(id_, f"{id_}_c"), coluna(f"{id_}_c", [f"{id_}_r", f"{id_}_v"]),
            texto(f"{id_}_r", rotulo, "caption"), texto(f"{id_}_v", ligar(caminho))]


def tela_resultado(dados: dict) -> list[dict]:
    """Divulgação progressiva: indicadores e ações à vista; explicação, gráfico e premissas em abas."""
    componentes = [
        coluna("root", ["cab", "kpis", "abas", "acoes_rotulo", "acoes"]),
        texto("cab", ligar("/titulo")),
        linha("kpis", ["k_ret", "k_vol", "k_sharpe", "k_cdi"], justify="spaceBetween"),
        *_kpi("k_ret", "Retorno histórico ao ano", "/carteira/retorno_txt"),
        *_kpi("k_vol", "Oscilação típica em um ano", "/carteira/vol_txt"),
        *_kpi("k_sharpe", "Retorno por unidade de risco", "/carteira/sharpe_txt"),
        *_kpi("k_cdi", "CDI no mesmo período", "/carteira/cdi_txt"),
        {"id": "abas", "component": "Tabs", "tabs": [
            {"title": "O que isso significa", "child": "interp_txt"},
            {"title": "Gráfico e pesos", "child": "graficos"},
            {"title": "Como foi calculado", "child": "rodape"},
        ]},
        texto("interp_txt", ligar("/interpretacao_md")),
        linha("graficos", ["fronteira", "pesos"]),
        {"id": "fronteira", "component": "FronteiraEficiente", "titulo": "Fronteira eficiente",
         "fronteira": ligar("/grafico/fronteira"), "nuvem": ligar("/grafico/nuvem"),
         "destaques": ligar("/grafico/destaques"), "selecionada": ligar("/grafico/selecionada"),
         "weight": 3},
        {"id": "pesos", "component": "BarrasPesos", "titulo": "Quanto vai em cada ativo",
         "itens": ligar("/carteira/barras_pesos"), "weight": 2},
        texto("rodape", ligar("/rodape")),
        texto("acoes_rotulo", "Quer comparar com outro perfil?", "caption"),
        linha("acoes", ["b_cons", "b_mod", "b_arr", "b_csv"]),
        *_botao_perfil("b_cons", "Mais conservadora", "conservador"),
        *_botao_perfil("b_mod", "Moderada", "moderado"),
        *_botao_perfil("b_arr", "Mais arrojada", "arrojado"),
        texto("b_csv_r", "Baixar planilha (CSV)"),
        botao_local("b_csv", "b_csv_r", "openUrl", {"url": ligar("/links/csv")}),
    ]
    return [criar_superficie("resultado", componentes, dados)]


def _botao_perfil(id_: str, rotulo: str, perfil: str) -> list[dict]:
    return [texto(f"{id_}_r", rotulo),
            botao_evento(id_, f"{id_}_r", "trocar_perfil", {"perfil": perfil},
                         mensagem=f"Mostrar a carteira {NOME_PERFIL[perfil]}")]


# --------------------------------------------------------------- tela 3: comparação (molde)

def tela_comparacao(res: ResultadoOtimizacao) -> list[dict]:
    colunas, componentes, dados = [], [], {}
    for perfil in PERFIS:
        c: Carteira = res.carteira_do_perfil(perfil)
        p = perfil[:4]
        colunas.append(f"{p}_card")
        componentes += [
            {**cartao(f"{p}_card", f"{p}_col"), "weight": 1},
            coluna(f"{p}_col", [f"{p}_t", f"{p}_ret", f"{p}_vol", f"{p}_sh", f"{p}_barras"]),
            texto(f"{p}_t", f"### {NOME_PERFIL[perfil].capitalize()}\n{c.nome}"),
            texto(f"{p}_ret", ligar(f"/{perfil}/ret")),
            texto(f"{p}_vol", ligar(f"/{perfil}/vol")),
            texto(f"{p}_sh", ligar(f"/{perfil}/sharpe"), "caption"),
            {"id": f"{p}_barras", "component": "BarrasPesos", "titulo": "Pesos",
             "itens": ligar(f"/{perfil}/pesos")},
        ]
        dados[perfil] = {
            "ret": f"Retorno: {pct(c.retorno)} a.a.", "vol": f"Volatilidade: {pct(c.volatilidade)} a.a.",
            "sharpe": f"Sharpe: {c.sharpe:.2f}".replace(".", ","),
            "pesos": [{"rotulo": t, "valor": round(w, 4)} for t, w in sorted(c.pesos.items(), key=lambda kv: -kv[1])],
        }
    componentes = [coluna("root", ["titulo", "linha"]),
                   texto("titulo", "## Três perfis, lado a lado"),
                   linha("linha", colunas), *componentes]
    return [criar_superficie("comparacao", componentes, dados)]


# --------------------------------------------------------------- tela 4: livre (escrita pelo LLM)

def caminhos_para_o_llm(dados: dict) -> dict[str, str]:
    """Lista de caminhos que o LLM pode ligar. Só texto já formatado e listas para gráficos."""
    caminhos = {
        "/titulo": "título da carteira atual (Markdown)",
        "/carteira/nome": "nome da carteira",
        "/carteira/retorno_txt": "retorno histórico anual",
        "/carteira/vol_txt": "volatilidade anual",
        "/carteira/sharpe_txt": "índice de Sharpe",
        "/carteira/cdi_txt": "CDI anual (taxa livre de risco)",
        "/carteira/frase_concentracao": "frase pronta sobre concentração",
        "/carteira/barras_pesos": "LISTA para BarrasPesos: peso de cada ativo",
        "/ativos_barras_vol": "LISTA para BarrasPesos: volatilidade de cada ativo",
        "/ativos_barras_retorno": "LISTA para BarrasPesos: retorno de cada ativo",
        "/interpretacao_md": "interpretação já escrita da carteira",
    }
    for a in dados.get("ativos", {}):
        caminhos[f"/ativos/{a}/retorno_txt"] = f"retorno anual de {a}"
        caminhos[f"/ativos/{a}/vol_txt"] = f"volatilidade anual de {a}"
    return caminhos


def validar_painel(painel, caminhos_validos: set[str]) -> str | None:
    """Guarda-corpo da UI livre. Devolve o primeiro problema encontrado ou None."""
    comps = painel.componentes
    ids = [c.id for c in comps]
    if len(ids) != len(set(ids)):
        return "Há ids repetidos."
    if "root" not in ids:
        return 'Falta o componente com id "root".'
    por_id = {c.id: c for c in comps}

    def filhos(c) -> list[str]:
        if hasattr(c, "children"):
            return list(c.children)
        if hasattr(c, "child"):
            return [c.child]
        return []

    for c in comps:
        for f in filhos(c):
            if f not in por_id:
                return f'O componente "{c.id}" aponta para "{f}", que não existe.'
        if c.component == "Text" and isinstance(c.text, str) and any(ch.isdigit() for ch in c.text):
            return f'O texto fixo de "{c.id}" tem algarismos. Use {{"@path": ...}} para números.'
        caminho = getattr(getattr(c, "text", None), "path", None) or getattr(getattr(c, "itens", None), "path", None)
        if caminho and caminho not in caminhos_validos:
            return f'O caminho "{caminho}" em "{c.id}" não existe no modelo de dados.'
        if c.component == "BarrasPesos" and "barras" not in c.itens.path:
            return f'BarrasPesos "{c.id}" precisa apontar para uma LISTA (caminhos com "barras").'

    visitados, pilha = set(), set()

    def dfs(i: str) -> str | None:
        if i in pilha:
            return f'Ciclo envolvendo "{i}".'
        if i in visitados:
            return None
        pilha.add(i)
        for f in filhos(por_id[i]):
            if erro := dfs(f):
                return erro
        pilha.discard(i)
        visitados.add(i)
        return None

    return dfs("root")


def tela_livre(surface_id: str, painel, dados: dict) -> list[dict]:
    componentes = []
    for c in painel.componentes:
        d = c.model_dump(by_alias=True)
        if c.component == "FronteiraEficiente":
            d.update({"fronteira": ligar("/grafico/fronteira"), "nuvem": ligar("/grafico/nuvem"),
                      "destaques": ligar("/grafico/destaques"), "selecionada": ligar("/grafico/selecionada")})
        componentes.append(d)
    return [criar_superficie(surface_id, componentes, dados)]
