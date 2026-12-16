"""Tabela de preços AO VIVO da OpenRouter (não precisa de chave).

Preço de LLM muda toda semana. Nunca deixe preço fixo no código: consulte.

Uso:  python scripts/precos_modelos.py
      python scripts/precos_modelos.py --filtro anthropic openai google --top 30
"""

import argparse

import httpx

CHAMADA = (2000, 800)  # tokens de entrada e saída de uma interpretação típica (case de créditos)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--filtro", nargs="*", default=["anthropic/", "openai/", "google/gemini",
                                                         "deepseek/", "qwen/", "z-ai/", "mistralai/"])
    parser.add_argument("--top", type=int, default=40)
    args = parser.parse_args()

    dados = httpx.get("https://openrouter.ai/api/v1/models", timeout=20).json()["data"]
    linhas = []
    for m in dados:
        if not any(m["id"].startswith(f) for f in args.filtro) or m["id"].endswith(":batch"):
            continue
        try:
            p_in, p_out = float(m["pricing"]["prompt"]), float(m["pricing"]["completion"])
        except (KeyError, TypeError, ValueError):
            continue
        if p_in < 0:
            continue
        estruturado = "structured_outputs" in m.get("supported_parameters", [])
        linhas.append((m["created"], m["id"], p_in * 1e6, p_out * 1e6,
                       CHAMADA[0] * p_in + CHAMADA[1] * p_out, m.get("context_length") or 0, estruturado))

    linhas.sort(reverse=True)  # mais recentes primeiro
    print(f"{'modelo':42} {'US$/1M ent':>10} {'US$/1M saí':>10} {'1 chamada':>10} {'contexto':>9} JSON")
    for _, mid, pin, pout, chamada, ctx, est in linhas[:args.top]:
        print(f"{mid:42} {pin:>10.3f} {pout:>10.3f} {chamada:>10.5f} {ctx // 1000:>8}k {'sim' if est else '-'}")
    print(f"\n1 chamada = {CHAMADA[0]} tokens de entrada + {CHAMADA[1]} de saída. Saída costuma custar 4 a 5x a entrada.")


if __name__ == "__main__":
    main()
