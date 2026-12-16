"""API do simulador. Rotas organizadas por operação de negócio, não por CRUD.

Rodar:  uvicorn app.main:app --reload --port 8000
Docs:   http://localhost:8000/docs
"""

from typing import Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from . import agente
from .config import obter_config
from .dados import carregar_precos
from .llm.cliente import LIVRO, precos_por_token
from .markowitz import otimizar

app = FastAPI(title="Simulador de Carteiras · Aula 6 · AdmTech M08",
              description="Markowitz em Python, interpretação com LLM e interface gerada pelo agente via A2UI.")

app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])


# ------------------------------------------------------------- mercado

@app.get("/api/mercado/ativos", tags=["Mercado"], summary="Universo de ativos e origem dos dados")
def listar_ativos():
    base = carregar_precos()
    return {"ativos": base.tickers, "descricao": base.descricao,
            "taxa_livre_risco": "CDI (SGS 12) acumulado na janela comum dos ativos escolhidos",
            "modo_offline": obter_config().modo_offline, "provedor": obter_config().provedor}


# ------------------------------------------------------------- carteiras (sem LLM)

class PedidoOtimizacao(BaseModel):
    ativos: list[str] = Field(min_length=2, examples=[["PETR4", "VALE3", "ITUB4", "WEGE3"]])
    peso_maximo: float = Field(0.40, gt=0, le=1)


@app.post("/api/carteiras/otimizar", tags=["Carteiras"], summary="Fronteira eficiente (Python puro, sem LLM)")
def otimizar_carteira(pedido: PedidoOtimizacao):
    base = carregar_precos()
    desconhecidos = [a for a in pedido.ativos if a not in base.tickers]
    if desconhecidos:
        raise HTTPException(422, f"Ativos fora da base: {desconhecidos}")
    res = otimizar(base.precos, pedido.ativos, peso_max=pedido.peso_maximo)
    return {"periodo": res.periodo, "taxa_livre_risco": round(res.taxa_livre_risco, 4),
            "carteiras": [c.como_dict() for c in (res.variancia_minima, res.maximo_sharpe, res.arrojada)],
            "fronteira": res.fronteira}


@app.get("/api/carteiras/{chave}/csv", tags=["Carteiras"], summary="Exportar carteira em CSV")
def exportar_csv(chave: str):
    if chave not in agente.CARTEIRAS_CSV:
        raise HTTPException(404, "Carteira não encontrada nesta execução do servidor.")
    return PlainTextResponse(agente.CARTEIRAS_CSV[chave], media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="carteira-{chave}.csv"'})


# ------------------------------------------------------------- agente (A2UI)

class Inicio(BaseModel):
    sessao: Optional[str] = None


class MensagemChat(BaseModel):
    sessao: str
    texto: str = Field(min_length=1, max_length=1000)


class AcaoA2UI(BaseModel):
    sessao: str
    mensagem: dict = Field(description='Envelope A2UI renderer -> agente: {"version": "1.0", "action": {...}}')


@app.post("/api/agente/iniciar", tags=["Agente"], summary="Abre a conversa e a tela de perfil")
def iniciar(corpo: Inicio):
    return agente.iniciar(corpo.sessao).como_dict()


@app.post("/api/agente/mensagem", tags=["Agente"], summary="Mensagem de texto do usuário")
def mensagem(corpo: MensagemChat):
    return agente.mensagem(corpo.sessao, corpo.texto).como_dict()


@app.post("/api/agente/acao", tags=["Agente"], summary="Clique em um componente A2UI (action)")
def acao(corpo: AcaoA2UI, request: Request):
    if corpo.mensagem.get("version") != "1.0" or "action" not in corpo.mensagem:
        raise HTTPException(422, "Esperado envelope A2UI v1.0 com 'action'.")
    origem = request.headers.get("origin") or "http://localhost:5173"
    return agente.acao(corpo.sessao, corpo.mensagem, origem).como_dict()


# ------------------------------------------------------------- custos de LLM

@app.get("/api/llm/custos", tags=["LLM"], summary="Livro-caixa das chamadas desta execução")
def custos():
    cfg = obter_config()
    return {**LIVRO.resumo(), "teto_usd": cfg.teto_gasto_usd, "modo_offline": cfg.modo_offline,
            "modelo_padrao": cfg.modelo_padrao, "provedor": cfg.provedor}


@app.get("/api/llm/precos", tags=["LLM"], summary="Preço por milhão de tokens de alguns modelos (OpenRouter, ao vivo)")
def precos(modelos: str = "anthropic/claude-haiku-5.5,openai/gpt-6-luna,deepseek/deepseek-v4.1-flash,"
                          "google/gemini-3.8-flash,anthropic/claude-sonnet-5.5,openai/gpt-6.2-sol,"
                          "anthropic/claude-opus-5.5,google/gemini-4-carbon"):
    saida = []
    for m in modelos.split(","):
        p_in, p_out = precos_por_token(m.strip())
        saida.append({"modelo": m.strip(), "entrada_por_milhao": round(p_in * 1e6, 3),
                      "saida_por_milhao": round(p_out * 1e6, 3),
                      "custo_de_1_interpretacao": round(2000 * p_in + 800 * p_out, 6)})
    return {"premissa": "1 interpretação = 2.000 tokens de entrada + 800 de saída", "modelos": saida}
