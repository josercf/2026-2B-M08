"""Mesma tarefa, vários modelos: qual é o mais barato que passa no teste?

Roda a interpretação da MESMA carteira em cada modelo e mede custo, tokens,
latência e se o texto passou na checagem de números (nenhum percentual inventado).
É uma "avaliação" (eval) em miniatura: o jeito honesto de escolher modelo.

Uso (precisa de OPENROUTER_API_KEY no .env):
    python scripts/comparar_modelos.py
    python scripts/comparar_modelos.py --modelos anthropic/claude-haiku-5.5 openai/gpt-6-luna --repeticoes 3
"""

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import agente  # noqa: E402
from app.config import obter_config  # noqa: E402
from app.dados import carregar_precos  # noqa: E402
from app.llm import cliente  # noqa: E402
from app.llm.tarefas import interpretar_carteira  # noqa: E402
from app.markowitz import otimizar  # noqa: E402

PADRAO = [
    "z-ai/glm-5.3:free",              # gratuito (com limite de uso)
    "deepseek/deepseek-v4.1-flash",   # muito barato
    "openai/gpt-6-luna",              # barato
    "anthropic/claude-haiku-5.5",     # barato
    "google/gemini-3.8-flash",        # intermediário
    "anthropic/claude-sonnet-5.5",    # forte
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--modelos", nargs="+", default=PADRAO)
    parser.add_argument("--repeticoes", type=int, default=2)
    args = parser.parse_args()

    cfg = obter_config()
    if cfg.modo_offline:
        sys.exit("Defina OPENROUTER_API_KEY no backend/.env para comparar modelos.")

    res = otimizar(carregar_precos().precos, ["PETR4", "VALE3", "ITUB4", "WEGE3", "BOVA11"],
                   peso_max=cfg.peso_maximo)
    s = agente.Sessao("comparacao")
    fatos = agente._fatos(res, "moderado", s)

    print(f"{'modelo':34} {'ok':>5} {'tokens':>7} {'US$/chamada':>12} {'seg':>6}  observação")
    print("-" * 90)
    for modelo in args.modelos:
        cfg.modelo_padrao = modelo
        cfg.modelos_reserva = ""  # sem reserva: queremos medir ESTE modelo
        oks, tokens, custo, tempo, obs = 0, 0, 0.0, 0.0, ""
        for i in range(args.repeticoes):
            cliente._CACHE.clear()  # sem cache: cada repetição é uma chamada nova
            fatos_i = {**fatos, "repeticao": i}  # muda o prompt para não reaproveitar nada
            inicio = time.perf_counter()
            try:
                _, reg = interpretar_carteira(fatos_i)
                oks += 1
                tokens += reg.tokens_entrada + reg.tokens_saida
                custo += reg.custo_usd
            except Exception as exc:  # reprovado na checagem ou erro do provedor
                obs = str(exc)[:45]
                ultimo = cliente.LIVRO.registros[-1] if cliente.LIVRO.registros else None
                if ultimo:
                    tokens += ultimo.tokens_entrada + ultimo.tokens_saida
                    custo += ultimo.custo_usd
            tempo += time.perf_counter() - inicio
        n = args.repeticoes
        print(f"{modelo:34} {oks}/{n:<3} {tokens // n:>7} {custo / n:>12.6f} {tempo / n:>6.1f}  {obs}")
    print(f"\nGasto total desta comparação: US$ {cliente.LIVRO.total_usd:.5f}")


if __name__ == "__main__":
    main()
