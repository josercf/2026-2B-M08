"""Cliente de LLM via OpenRouter com as boas práticas da aula embutidas.

1. Chave só no servidor (lida do .env), nunca no navegador.
2. Saída estruturada: pedimos JSON com schema e VALIDAMOS com Pydantic.
3. Modelos de reserva: se o primeiro falhar, a OpenRouter tenta o próximo.
4. Retentativa com espera crescente em 429/5xx.
5. Cache por conteúdo: a mesma pergunta não é paga duas vezes.
6. Registro de custo por chamada (tokens, US$, latência) e teto de gasto.
7. Modo offline: sem chave, a demo continua (respostas de regras fixas).
"""

from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from dataclasses import asdict, dataclass, field
from typing import Callable, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from ..config import obter_config

T = TypeVar("T", bound=BaseModel)


class GastoExcedido(RuntimeError):
    pass


@dataclass
class RegistroChamada:
    tarefa: str
    modelo: str
    tokens_entrada: int
    tokens_saida: int
    custo_usd: float
    latencia_ms: int
    cache: bool = False
    offline: bool = False
    tentativas: int = 1
    observacao: str = ""


@dataclass
class Livro:
    """Livro-caixa das chamadas de LLM desta execução do servidor."""

    registros: list[RegistroChamada] = field(default_factory=list)

    @property
    def total_usd(self) -> float:
        return round(sum(r.custo_usd for r in self.registros), 6)

    def resumo(self) -> dict:
        return {
            "total_usd": self.total_usd,
            "chamadas": len(self.registros),
            "tokens_entrada": sum(r.tokens_entrada for r in self.registros),
            "tokens_saida": sum(r.tokens_saida for r in self.registros),
            "registros": [asdict(r) for r in self.registros[-30:]],
        }


LIVRO = Livro()
_CACHE: dict[str, tuple[dict, RegistroChamada]] = {}
_PRECOS: dict[str, tuple[float, float]] = {}
_TRAVA_PRECOS = threading.Lock()


def _chave_cache(modelo: str, mensagens: list[dict], schema: dict | None) -> str:
    bruto = json.dumps({"m": modelo, "msgs": mensagens, "s": schema}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(bruto.encode()).hexdigest()


def precos_por_token(modelo: str) -> tuple[float, float]:
    """Preço (entrada, saída) em US$ por token, da API pública da OpenRouter. Usado só como estimativa."""
    with _TRAVA_PRECOS:  # duas requisições ao mesmo tempo não podem ler a tabela pela metade
        if not _PRECOS:
            tabela = {}
            try:
                dados = httpx.get("https://openrouter.ai/api/v1/models", timeout=20).json()["data"]
                for m in dados:
                    p = m.get("pricing", {})
                    try:
                        tabela[m["id"]] = (float(p.get("prompt", 0)), float(p.get("completion", 0)))
                    except (TypeError, ValueError):
                        continue
            except Exception:
                pass
            _PRECOS.update(tabela)
    return _PRECOS.get(modelo, (0.0, 0.0))


def _schema_estrito(modelo_pydantic: type[BaseModel]) -> dict:
    """Schema JSON no subconjunto aceito pelo modo estrito dos provedores.

    Tiramos limites (tamanho, padrão) que nem todo provedor aceita: o Pydantic
    continua checando tudo isso do nosso lado, depois da resposta.
    """
    schema = modelo_pydantic.model_json_schema(by_alias=True)
    remover = {"pattern", "maxLength", "minLength", "maxItems", "minItems", "format", "default",
               "discriminator", "title"}

    def fechar(no):
        """`no` é sempre um nó de schema (nunca o dicionário de nomes de campos)."""
        if isinstance(no, list):
            for v in no:
                fechar(v)
            return
        if not isinstance(no, dict):
            return
        for chave in remover:
            no.pop(chave, None)
        if "oneOf" in no:
            no["anyOf"] = no.pop("oneOf")
        if isinstance(no.get("properties"), dict):
            no["type"] = "object"
            no["additionalProperties"] = False
            no["required"] = list(no["properties"])
            for sub in no["properties"].values():
                fechar(sub)
        for chave in ("items", "anyOf", "allOf"):
            if chave in no:
                fechar(no[chave])
        for sub in no.get("$defs", {}).values():
            fechar(sub)

    fechar(schema)
    return schema


def chamar_estruturado(
    tarefa: str,
    mensagens: list[dict],
    formato: type[T],
    modelo: str | None = None,
    temperatura: float = 0.2,
    max_tokens: int = 900,
    offline: Callable[[], T] | None = None,
    validar_extra: Callable[[T], str | None] | None = None,
) -> tuple[T, RegistroChamada]:
    """Chama o LLM pedindo JSON no formato `formato` e devolve o objeto já validado.

    `validar_extra` recebe o objeto e devolve uma mensagem de erro (ou None). É onde
    entram as checagens de negócio, como "todo número citado existe nos dados".
    Em caso de erro, o modelo recebe o erro e tem UMA nova chance. Se falhar de novo,
    a exceção sobe e quem chamou decide o plano B.
    """
    cfg = obter_config()
    if cfg.modo_offline:
        if offline is None:
            raise RuntimeError("Sem chave de API e sem resposta offline para esta tarefa.")
        inicio = time.perf_counter()
        objeto = offline()
        reg = RegistroChamada(tarefa, "offline (regras fixas)", 0, 0, 0.0,
                              int((time.perf_counter() - inicio) * 1000), offline=True)
        LIVRO.registros.append(reg)
        return objeto, reg

    if LIVRO.total_usd >= cfg.teto_gasto_usd:
        raise GastoExcedido(f"Teto de gasto de US$ {cfg.teto_gasto_usd:.2f} atingido nesta sessão.")

    modelo = modelo or cfg.modelo_padrao
    schema = _schema_estrito(formato)
    chave = _chave_cache(modelo, mensagens, schema)
    if chave in _CACHE:
        dados, reg_original = _CACHE[chave]
        reg = RegistroChamada(tarefa, reg_original.modelo, 0, 0, 0.0, 0, cache=True,
                              observacao="resposta reaproveitada do cache")
        LIVRO.registros.append(reg)
        return formato.model_validate(dados), reg

    conversa = list(mensagens)
    total_in = total_out = 0
    custo = 0.0
    inicio = time.perf_counter()
    ultimo_erro = ""
    for tentativa in (1, 2):
        corpo = {
            "model": modelo,
            "models": [modelo, *[m for m in cfg.lista_reserva if m != modelo]],
            "messages": conversa,
            "temperature": temperatura,
            "max_tokens": max_tokens,
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": formato.__name__, "strict": True, "schema": schema},
            },
            "provider": {"require_parameters": True},
        }
        resposta = (_post_com_retentativa(corpo) if cfg.provedor == "OpenRouter"
                    else _post_anthropic(corpo, schema))
        uso = resposta.get("usage") or {}
        t_in, t_out = int(uso.get("prompt_tokens", 0)), int(uso.get("completion_tokens", 0))
        total_in += t_in
        total_out += t_out
        modelo_usado = resposta.get("model", modelo)
        if uso.get("cost") is not None:
            custo += float(uso["cost"])
        else:
            p_in, p_out = precos_por_token(modelo_usado)
            custo += t_in * p_in + t_out * p_out
        texto = resposta["choices"][0]["message"].get("content") or ""
        try:
            objeto = formato.model_validate_json(_limpar_json(texto))
            erro_negocio = validar_extra(objeto) if validar_extra else None
            if erro_negocio is None:
                reg = RegistroChamada(tarefa, modelo_usado, total_in, total_out, round(custo, 6),
                                      int((time.perf_counter() - inicio) * 1000), tentativas=tentativa)
                LIVRO.registros.append(reg)
                _CACHE[chave] = (objeto.model_dump(), reg)
                return objeto, reg
            ultimo_erro = erro_negocio
        except ValidationError as exc:
            ultimo_erro = f"JSON fora do formato: {exc.errors()[:3]}"
        conversa = [*conversa, {"role": "assistant", "content": texto},
                    {"role": "user", "content": f"Sua resposta foi rejeitada pela validação: {ultimo_erro}. "
                                                "Corrija e responda de novo, só com o JSON."}]

    reg = RegistroChamada(tarefa, modelo, total_in, total_out, round(custo, 6),
                          int((time.perf_counter() - inicio) * 1000), tentativas=2,
                          observacao=f"rejeitada: {ultimo_erro[:160]}")
    LIVRO.registros.append(reg)
    raise ValueError(ultimo_erro)


def _limpar_json(texto: str) -> str:
    texto = texto.strip()
    if texto.startswith("```"):
        texto = texto.split("\n", 1)[1].rsplit("```", 1)[0]
    return texto


def _modelo_anthropic(modelo: str) -> str:
    """'anthropic/claude-haiku-5.5' (nome da OpenRouter) vira 'claude-haiku-5-5' (nome da API da Anthropic).
    Modelo de outro fornecedor não existe na Anthropic: cai no Haiku, o mais barato."""
    if modelo.startswith("anthropic/"):
        return modelo.split("/", 1)[1].replace(".", "-")
    return "claude-haiku-5-5"


def _post_anthropic(corpo: dict, schema: dict, tentativas: int = 3) -> dict:
    """Mesma chamada, pela API de Mensagens da Anthropic, devolvida no formato da OpenRouter.

    A Anthropic recebe o schema dentro do prompt de sistema; quem garante o formato
    continua sendo a validação Pydantic do nosso lado, com a segunda chance de sempre.
    O custo é calculado com o preço público por token (a resposta traz só os tokens).
    """
    cfg = obter_config()
    sistema = "\n\n".join(m["content"] for m in corpo["messages"] if m["role"] == "system")
    sistema += ("\n\nResponda SOMENTE com um objeto JSON válido, sem texto antes ou depois e sem "
                "bloco de código, seguindo este JSON Schema:\n" + json.dumps(schema, ensure_ascii=False))
    modelo = _modelo_anthropic(corpo["model"])
    pedido = {
        "model": modelo,
        "max_tokens": corpo["max_tokens"],
        "temperature": corpo["temperature"],
        "system": sistema,
        "messages": [m for m in corpo["messages"] if m["role"] != "system"],
    }
    cabecalhos = {"x-api-key": cfg.anthropic_api_key, "anthropic-version": "2023-06-01",
                  "content-type": "application/json"}
    espera = 1.0
    for i in range(tentativas):
        try:
            resp = httpx.post(f"{cfg.anthropic_url}/messages", json=pedido, headers=cabecalhos, timeout=60)
            if resp.status_code in (429, 500, 502, 503, 504, 529) and i < tentativas - 1:
                time.sleep(espera)
                espera *= 2
                continue
            if resp.status_code >= 400:
                motivo = _motivo_do_erro(resp)
                # Modelos recentes podem recusar parâmetros de amostragem: tenta uma vez sem eles.
                if resp.status_code == 400 and "temperature" in pedido and "temperature" in motivo.lower():
                    pedido.pop("temperature")
                    continue
                raise RuntimeError(f"Anthropic respondeu {resp.status_code}: {motivo}")
            dados = resp.json()
            texto = "".join(b.get("text", "") for b in dados.get("content", []) if b.get("type") == "text")
            uso = dados.get("usage", {})
            # 'claude-haiku-5-5' volta a 'anthropic/claude-haiku-5.5' para achar o preço na tabela pública
            nome = "anthropic/" + re.sub(r"-(\d+)-(\d+)$", r"-\1.\2", dados.get("model", modelo))
            return {"model": nome, "choices": [{"message": {"content": texto}}],
                    "usage": {"prompt_tokens": uso.get("input_tokens", 0),
                              "completion_tokens": uso.get("output_tokens", 0)}}
        except httpx.TransportError:
            if i == tentativas - 1:
                raise
            time.sleep(espera)
            espera *= 2
    raise RuntimeError("Falha ao chamar a API da Anthropic")


def _motivo_do_erro(resp: httpx.Response) -> str:
    """Mensagem legível do erro do provedor (o corpo JSON traz o motivo real)."""
    try:
        dados = resp.json()
        erro = dados.get("error", dados)
        return str(erro.get("message") or erro)[:300]
    except Exception:
        return resp.text[:300]


def _post_com_retentativa(corpo: dict, tentativas: int = 3) -> dict:
    cfg = obter_config()
    cabecalhos = {
        "Authorization": f"Bearer {cfg.openrouter_api_key}",
        "HTTP-Referer": "https://inteli.edu.br",
        "X-Title": "Inteli AdmTech M08 - Aula 6",
    }
    espera = 1.0
    for i in range(tentativas):
        try:
            resp = httpx.post(f"{cfg.openrouter_url}/chat/completions", json=corpo,
                              headers=cabecalhos, timeout=45)
            if resp.status_code in (429, 500, 502, 503, 504) and i < tentativas - 1:
                time.sleep(espera)
                espera *= 2
                continue
            if resp.status_code >= 400:
                raise RuntimeError(f"OpenRouter respondeu {resp.status_code}: {_motivo_do_erro(resp)}")
            return resp.json()
        except httpx.TransportError:
            if i == tentativas - 1:
                raise
            time.sleep(espera)
            espera *= 2
    raise RuntimeError("Falha ao chamar a OpenRouter")
