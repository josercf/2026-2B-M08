"""As três tarefas em que o LLM entra. Cada uma tem: prompt versionado, formato de
saída validado por Pydantic, checagem de negócio e plano B sem LLM."""

from __future__ import annotations

import re
import unicodedata
from pathlib import Path
from typing import Optional, Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

from ..config import obter_config
from .cliente import RegistroChamada, chamar_estruturado

PROMPTS = Path(__file__).parent / "prompts"

EMPRESAS = {
    "PETR4": "Petrobras", "VALE3": "Vale", "SUZB3": "Suzano", "ITUB4": "Itaú Unibanco",
    "BBDC4": "Bradesco", "BBAS3": "Banco do Brasil", "WEGE3": "WEG", "ABEV3": "Ambev",
    "B3SA3": "B3", "EGIE3": "Engie Brasil", "RENT3": "Localiza", "MGLU3": "Magazine Luiza",
    "BOVA11": "ETF do Ibovespa", "IVVB11": "ETF do S&P 500", "GOLD11": "ETF de ouro",
}


def _prompt(nome: str, **campos) -> str:
    return (PROMPTS / nome).read_text(encoding="utf-8").format(**campos)


# ---------------------------------------------------------------- 1. entender o pedido

class Pedido(BaseModel):
    intencao: Literal["montar_carteira", "comparar_perfis", "pergunta_livre", "fora_do_escopo"]
    perfil: Optional[Literal["conservador", "moderado", "arrojado"]]
    valor_investido: Optional[float]
    horizonte_anos: Optional[int]
    ativos: list[str]
    ativos_nao_reconhecidos: list[str]
    resposta_curta: str = Field(max_length=300)


def entender_pedido(texto: str, universo: list[str]) -> tuple[Pedido, RegistroChamada]:
    tabela = "\n".join(f"- {t}: {EMPRESAS.get(t, t)}" for t in universo)
    mensagens = [
        {"role": "system", "content": _prompt("entender_pedido_v1.md", universo=tabela)},
        {"role": "user", "content": texto},
    ]

    pedido, reg = chamar_estruturado("entender_pedido", mensagens, Pedido, temperatura=0.0,
                                     max_tokens=400, offline=lambda: _pedido_offline(texto, universo))
    # O que dá para consertar com código, conserta-se com código (de graça e sem nova chamada).
    fora = [a for a in pedido.ativos if a not in universo]
    if fora:
        pedido = pedido.model_copy(update={
            "ativos": [a for a in pedido.ativos if a in universo],
            "ativos_nao_reconhecidos": [*pedido.ativos_nao_reconhecidos, *fora]})
    return pedido, reg


def _sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s.lower()) if unicodedata.category(c) != "Mn")


APELIDOS = {"petrobras": "PETR4", "vale": "VALE3", "suzano": "SUZB3", "itau": "ITUB4", "bradesco": "BBDC4",
            "banco do brasil": "BBAS3", "weg": "WEGE3", "ambev": "ABEV3", "b3": "B3SA3", "ibovespa": "BOVA11",
            "bova": "BOVA11", "engie": "EGIE3", "localiza": "RENT3", "magazine luiza": "MGLU3",
            "magalu": "MGLU3", "s&p": "IVVB11", "ouro": "GOLD11"}


def _pedido_offline(texto: str, universo: list[str]) -> Pedido:
    t = _sem_acento(texto)
    ativos = [u for u in universo if u.lower() in t]
    for apelido, ticker in APELIDOS.items():
        if re.search(rf"\b{apelido}\b", t) and ticker in universo and ticker not in ativos:
            ativos.append(ticker)
    perfil = next((p for p in ("conservador", "moderado", "arrojado") if p in t), None)
    valor = None
    if m := re.search(r"(\d+[\d.,]*)\s*(mil|k)\b", t):
        valor = float(m.group(1).replace(".", "").replace(",", ".")) * 1000
    elif m := re.search(r"r\$\s*([\d.]+(?:,\d+)?)", t):
        valor = float(m.group(1).replace(".", "").replace(",", "."))
    horizonte = int(m.group(1)) if (m := re.search(r"(\d+)\s*anos?", t)) else None
    if any(p in t for p in ("comprar", "vender", "amanha", "vai subir", "vai cair", "previs")):
        intencao = "fora_do_escopo"
    elif "compar" in t and "perf" in t:
        intencao = "comparar_perfis"
    elif ativos or perfil or valor:
        intencao = "montar_carteira"
    elif "?" in texto or any(p in t for p in ("mostr", "qual", "quais", "explic")):
        intencao = "pergunta_livre"
    else:
        intencao = "fora_do_escopo"
    resumo = {
        "montar_carteira": "Entendi.",
        "comparar_perfis": "Vou comparar as carteiras dos três perfis.",
        "pergunta_livre": "Vou montar um painel para responder.",
        "fora_do_escopo": "O simulador monta e explica carteiras; não faz recomendação individual nem previsão.",
    }[intencao]
    return Pedido(intencao=intencao, perfil=perfil, valor_investido=valor, horizonte_anos=horizonte,
                  ativos=ativos, ativos_nao_reconhecidos=[], resposta_curta=resumo)  # o modo offline aparece nos bastidores, não na fala


# ---------------------------------------------------------------- 2. interpretar a carteira

class Interpretacao(BaseModel):
    resumo: str = Field(max_length=700)
    leitura_do_risco: str = Field(max_length=500)
    pontos_de_atencao: list[str] = Field(min_length=1, max_length=3)
    pergunta_ao_cliente: str = Field(max_length=250)

    def como_markdown(self) -> str:
        pontos = "\n".join(f"- {p}" for p in self.pontos_de_atencao)
        return (f"{self.resumo}\n\n**Risco.** {self.leitura_do_risco}\n\n**Pontos de atenção**\n{pontos}"
                f"\n\n**Para conversar:** {self.pergunta_ao_cliente}")


NUMERO_PCT = re.compile(r"(-?\d+(?:[.,]\d+)?)\s*%")


def numeros_nao_ancorados(texto: str, permitidos: list[float], tolerancia: float = 0.15) -> list[str]:
    """Devolve os percentuais citados no texto que não batem com nenhum número dos fatos.

    É a checagem anti-alucinação: o texto pode até ser bonito, mas se citar um número que
    o otimizador não produziu, ele é rejeitado.
    """
    suspeitos = []
    for bruto in NUMERO_PCT.findall(texto):
        valor = float(bruto.replace(",", "."))
        if not any(abs(valor - p) <= tolerancia for p in permitidos):
            suspeitos.append(bruto + "%")
    return suspeitos


def interpretar_carteira(fatos: dict) -> tuple[Interpretacao, RegistroChamada]:
    import json

    permitidos = fatos["_numeros_permitidos_pct"]
    fatos_publicos = {k: v for k, v in fatos.items() if not k.startswith("_")}
    mensagens = [
        {"role": "system", "content": _prompt("interpretar_carteira_v1.md")},
        {"role": "user", "content": "FATOS:\n" + json.dumps(fatos_publicos, ensure_ascii=False, indent=1)},
    ]

    def checar(i: Interpretacao) -> str | None:
        texto = " ".join([i.resumo, i.leitura_do_risco, *i.pontos_de_atencao, i.pergunta_ao_cliente])
        ruins = numeros_nao_ancorados(texto, permitidos)
        return f"Estes percentuais não existem nos FATOS: {ruins}. Use só os números dados." if ruins else None

    return chamar_estruturado("interpretar_carteira", mensagens, Interpretacao, temperatura=0.3,
                              max_tokens=700, offline=lambda: interpretacao_por_regras(fatos),
                              validar_extra=checar)


def interpretacao_por_regras(f: dict) -> Interpretacao:
    """Plano B (e modo offline): texto montado por regra, sem LLM. Sempre correto, pouco elegante."""
    c = f["carteira"]
    abaixo_cdi = c["retorno_pct"] < f["taxa_livre_risco_pct"]
    maior = max(c["pesos_pct"].items(), key=lambda kv: kv[1])
    resumo = (f"Para o perfil {f['perfil']}, o otimizador sugeriu a carteira de {c['nome']}, "
              f"com retorno histórico de {_pct(c['retorno_pct'])} ao ano e volatilidade de {_pct(c['volatilidade_pct'])}. "
              f"O maior peso é {maior[0]}, com {_pct(maior[1])}.")
    risco = (f"Uma volatilidade de {_pct(c['volatilidade_pct'])} indica quanto o valor costuma oscilar em um ano. "
             + ("No período analisado, a carteira rendeu menos que o CDI, por isso o Sharpe ficou negativo."
                if abaixo_cdi else "O Sharpe positivo indica que o retorno superou o CDI no período."))
    pontos = [f"Retorno passado não garante retorno futuro ({f['periodo']})."]
    if maior[1] >= 35:
        pontos.append(f"Concentração relevante em {maior[0]}.")
    return Interpretacao(resumo=resumo, leitura_do_risco=risco, pontos_de_atencao=pontos[:3],
                         pergunta_ao_cliente="Você aceitaria ver o saldo cair nessa proporção em um ano ruim?")


def _pct(x: float) -> str:
    return f"{x:.1f}%".replace(".", ",")


# ---------------------------------------------------------------- 3. compor uma tela livre (A2UI)

class Ligacao(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    path: str = Field(alias="@path")


class _Base(BaseModel):
    id: str = Field(pattern=r"^[a-zA-Z][a-zA-Z0-9_]{0,40}$")


class CColuna(_Base):
    component: Literal["Column"]
    children: list[str]


class CLinha(_Base):
    component: Literal["Row"]
    children: list[str]


class CCartao(_Base):
    component: Literal["Card"]
    child: str


class CDivisor(_Base):
    component: Literal["Divider"]


class CTexto(_Base):
    component: Literal["Text"]
    text: Union[str, Ligacao]
    variant: Literal["body", "caption"]


class CBarras(_Base):
    component: Literal["BarrasPesos"]
    itens: Ligacao
    titulo: str


class CFronteira(_Base):
    component: Literal["FronteiraEficiente"]
    titulo: str


Componente = Annotated[Union[CColuna, CLinha, CCartao, CDivisor, CTexto, CBarras, CFronteira],
                       Field(discriminator="component")]


class Painel(BaseModel):
    titulo_da_resposta: str = Field(max_length=120)
    componentes: list[Componente] = Field(max_length=25)


def compor_painel(pergunta: str, resumo_dados: str, caminhos: dict[str, str],
                  validar_tela) -> tuple[Painel, RegistroChamada]:
    lista = "\n".join(f"- {c}: {d}" for c, d in caminhos.items())
    mensagens = [
        {"role": "system", "content": _prompt("compor_painel_v1.md", modelo_dados=resumo_dados, caminhos=lista)},
        {"role": "user", "content": pergunta},
    ]
    cfg = obter_config()
    return chamar_estruturado("compor_painel", mensagens, Painel, modelo=cfg.modelo_ui_livre,
                              temperatura=0.2, max_tokens=1800, validar_extra=validar_tela,
                              offline=lambda: painel_por_regras(pergunta))


def painel_por_regras(pergunta: str = "") -> Painel:
    """Plano B: um molde escolhido por palavra-chave. Sem LLM, sem criatividade, sem erro."""
    t = _sem_acento(pergunta)
    if "risco" in t or "volat" in t:
        titulo, rotulo, caminho = "Risco de cada ativo", "Volatilidade anual por ativo", "/ativos_barras_vol"
        nota = "Volatilidade histórica anualizada de cada ativo, calculada pelo Python."
    elif "retorno" in t or "rend" in t:
        titulo, rotulo, caminho = "Retorno de cada ativo", "Retorno anual por ativo", "/ativos_barras_retorno"
        nota = "Retorno histórico anualizado de cada ativo, calculado pelo Python."
    else:
        titulo, rotulo, caminho = "Onde está o peso da carteira", "Peso por ativo", "/carteira/barras_pesos"
        nota = {"@path": "/carteira/frase_concentracao"}
    return Painel.model_validate({
        "titulo_da_resposta": f"{titulo}: montei o painel ao lado.",  # a origem (regras) aparece nos bastidores
        "componentes": [
            {"id": "root", "component": "Card", "child": "col"},
            {"id": "col", "component": "Column", "children": ["t", "barras", "div", "nota"]},
            {"id": "t", "component": "Text", "variant": "body", "text": f"## {titulo}"},
            {"id": "barras", "component": "BarrasPesos", "titulo": rotulo, "itens": {"@path": caminho}},
            {"id": "div", "component": "Divider"},
            {"id": "nota", "component": "Text", "variant": "caption", "text": nota},
        ],
    })
