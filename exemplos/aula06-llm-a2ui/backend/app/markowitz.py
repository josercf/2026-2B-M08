"""Otimização de Markowitz. Código determinístico: o LLM nunca faz conta.

Regra de ouro da aula: o modelo de linguagem interpreta e conversa; quem calcula
é Python testado. Mesma entrada, mesma saída, sempre.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.optimize import minimize

DIAS_UTEIS = 252


@dataclass
class Carteira:
    nome: str
    pesos: dict[str, float]
    retorno: float
    volatilidade: float
    sharpe: float

    def como_dict(self) -> dict:
        return {
            "nome": self.nome,
            "pesos": {k: round(v, 4) for k, v in self.pesos.items()},
            "retorno": round(self.retorno, 4),
            "volatilidade": round(self.volatilidade, 4),
            "sharpe": round(self.sharpe, 3),
        }


@dataclass
class ResultadoOtimizacao:
    ativos: list[str]
    taxa_livre_risco: float
    variancia_minima: Carteira
    maximo_sharpe: Carteira
    arrojada: Carteira
    fronteira: list[dict]  # [{"vol":..., "ret":...}]
    nuvem: list[dict]  # carteiras aleatórias (Monte Carlo)
    retorno_ativos: dict[str, float]
    vol_ativos: dict[str, float]
    pregoes: int
    periodo: str

    def carteira_do_perfil(self, perfil: str) -> Carteira:
        return {
            "conservador": self.variancia_minima,
            "moderado": self.maximo_sharpe,
            "arrojado": self.arrojada,
        }[perfil]


def _estatisticas(precos: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    retornos = precos.pct_change(fill_method=None).dropna()
    mu = retornos.mean().to_numpy() * DIAS_UTEIS
    sigma = retornos.cov().to_numpy() * DIAS_UTEIS
    return mu, sigma


def _metricas(w: np.ndarray, mu: np.ndarray, sigma: np.ndarray, rf: float) -> tuple[float, float, float]:
    ret = float(w @ mu)
    vol = float(np.sqrt(w @ sigma @ w))
    return ret, vol, (ret - rf) / vol if vol > 0 else 0.0


def _otimizar(objetivo, n: int, peso_max: float, restricoes_extra=()) -> np.ndarray:
    limites = [(0.0, peso_max)] * n
    restricoes = [{"type": "eq", "fun": lambda w: np.sum(w) - 1.0}, *restricoes_extra]
    w0 = np.full(n, 1.0 / n)
    res = minimize(objetivo, w0, method="SLSQP", bounds=limites, constraints=restricoes,
                   options={"maxiter": 500, "ftol": 1e-10})
    if not res.success:
        raise RuntimeError(f"Otimizador não convergiu: {res.message}")
    w = np.clip(res.x, 0, None)
    return w / w.sum()


def otimizar(precos: pd.DataFrame, ativos: list[str], rf: float | None = None, peso_max: float = 0.40,
             pontos_fronteira: int = 30, n_monte_carlo: int = 1500, semente: int = 7) -> ResultadoOtimizacao:
    if len(ativos) < 2:
        raise ValueError("Escolha pelo menos 2 ativos.")
    peso_max = max(peso_max, 1.0 / len(ativos))  # com poucos ativos o teto precisa ceder
    dados = precos[ativos].dropna()  # janela comum dos ativos escolhidos (ADR-009)
    if rf is None:
        from .dados import taxa_livre_risco
        rf = taxa_livre_risco(dados.index.min(), dados.index.max())
    mu, sigma = _estatisticas(dados)
    n = len(ativos)

    def carteira(nome: str, w: np.ndarray) -> Carteira:
        ret, vol, sh = _metricas(w, mu, sigma, rf)
        return Carteira(nome, {a: float(p) for a, p in zip(ativos, w) if p > 1e-4}, ret, vol, sh)

    w_minvar = _otimizar(lambda w: w @ sigma @ w, n, peso_max)
    w_sharpe = _otimizar(lambda w: -_metricas(w, mu, sigma, rf)[2], n, peso_max)

    # Fronteira: para cada retorno-alvo, a menor variância possível.
    ret_min = float(w_minvar @ mu)
    w_maxret = _otimizar(lambda w: -(w @ mu), n, peso_max)
    ret_max = float(w_maxret @ mu)
    fronteira = []
    for alvo in np.linspace(ret_min, ret_max, pontos_fronteira):
        try:
            w = _otimizar(lambda w: w @ sigma @ w, n, peso_max,
                          [{"type": "eq", "fun": lambda w, a=alvo: w @ mu - a}])
            r, v, _ = _metricas(w, mu, sigma, rf)
            fronteira.append({"vol": round(v, 4), "ret": round(r, 4)})
        except RuntimeError:
            continue

    # Perfil arrojado: aceita mais concentração (teto +20 p.p.) e mira o ponto a meio
    # caminho entre o retorno do máximo Sharpe e o maior retorno possível com esse teto.
    peso_max_arrojado = min(1.0, peso_max + 0.20)
    ret_sharpe = float(w_sharpe @ mu)
    w_maxret_arr = _otimizar(lambda w: -(w @ mu), n, peso_max_arrojado)
    alvo_arrojado = ret_sharpe + 0.5 * (float(w_maxret_arr @ mu) - ret_sharpe)
    w_arrojada = _otimizar(lambda w: w @ sigma @ w, n, peso_max_arrojado,
                           [{"type": "ineq", "fun": lambda w: w @ mu - alvo_arrojado}])

    rng = np.random.default_rng(semente)
    nuvem = []
    for w in rng.dirichlet(np.ones(n), n_monte_carlo):
        r, v, _ = _metricas(w, mu, sigma, rf)
        nuvem.append({"vol": round(v, 4), "ret": round(r, 4)})

    vols = np.sqrt(np.diag(sigma))
    return ResultadoOtimizacao(
        ativos=ativos,
        taxa_livre_risco=rf,
        variancia_minima=carteira("Variância mínima", w_minvar),
        maximo_sharpe=carteira("Máximo Sharpe", w_sharpe),
        arrojada=carteira("Arrojada (fronteira)", w_arrojada),
        fronteira=fronteira,
        nuvem=nuvem,
        retorno_ativos={a: round(float(m), 4) for a, m in zip(ativos, mu)},
        vol_ativos={a: round(float(v), 4) for a, v in zip(ativos, vols)},
        pregoes=len(dados),
        periodo=f"{dados.index.min():%d/%m/%Y} a {dados.index.max():%d/%m/%Y}",
    )
