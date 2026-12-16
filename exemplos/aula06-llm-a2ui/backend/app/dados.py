"""Dados de mercado: o snapshot do acervo, em dados/ na raiz do repositório.

Mesma regra das seis aulas (ADR-009 do acervo): a lacuna isolada de um ativo que
já negociava recebe o último preço (ffill), nada é preenchido antes da primeira
cotação, e a análise conjunta usa a janela comum dos ativos escolhidos. A taxa
livre de risco é o CDI (SGS 12) acumulado nessa mesma janela, anualizado por 252.

Procura dados/ subindo a partir deste arquivo; a variável M08_DADOS aponta outra
pasta. Sem pasta local, lê a URL bruta do repositório, a menos que M08_OFFLINE=1.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
import pandas as pd

URL_BRUTA = "https://raw.githubusercontent.com/josercf/2026-2B-M08/main/dados/"
PREGOES_ANO = 252


def _pasta_dados() -> str | None:
    if os.environ.get("M08_DADOS"):
        return os.environ["M08_DADOS"]
    pasta = os.path.dirname(os.path.abspath(__file__))
    for _ in range(7):
        candidata = os.path.join(pasta, "dados")
        if os.path.exists(os.path.join(candidata, "precos_ajustados.csv")):
            return candidata
        pasta = os.path.dirname(pasta)
    return None


def _ler_csv(nome: str, **kwargs) -> pd.DataFrame:
    pasta = _pasta_dados()
    if pasta:
        return pd.read_csv(os.path.join(pasta, nome), **kwargs)
    if os.environ.get("M08_OFFLINE") == "1":
        raise FileNotFoundError("dados/ não encontrado e M08_OFFLINE=1 desliga a rede")
    return pd.read_csv(URL_BRUTA + nome, **kwargs)


@dataclass(frozen=True)
class BaseDePrecos:
    precos: pd.DataFrame  # índice = data, colunas = tickers (Adj Close, lacunas isoladas preenchidas)
    descricao: str

    @property
    def tickers(self) -> list[str]:
        return list(self.precos.columns)

    def janela_comum(self, ativos: list[str]) -> pd.DataFrame:
        return self.precos[ativos].dropna()


@lru_cache
def carregar_precos() -> BaseDePrecos:
    tabela = _ler_csv("precos_ajustados.csv", index_col="data", parse_dates=["data"])
    inicio, fim = tabela.index.min().date(), tabela.index.max().date()
    return BaseDePrecos(tabela.ffill(),
                        f"snapshot do acervo (Yahoo Finance, Adj Close), {inicio:%d/%m/%Y} a {fim:%d/%m/%Y}")


@lru_cache
def _cdi() -> pd.Series:
    return _ler_csv("cdi_diario.csv", index_col="data", parse_dates=["data"])["valor"] / 100


def taxa_livre_risco(inicio, fim) -> float:
    """CDI acumulado entre as datas, anualizado por 252 pregões."""
    recorte = _cdi().loc[inicio:fim]
    return float(np.prod(1 + recorte) ** (PREGOES_ANO / len(recorte)) - 1)
