"""O agente: decide o que fazer, chama Python para calcular, chama o LLM para
entender e explicar, e responde com mensagens A2UI.

Fluxo de uma mensagem de chat:
  texto -> [LLM] entender_pedido -> (preenche formulário | compara perfis | monta painel livre)
Fluxo de um clique (action A2UI):
  otimizar_carteira -> [Python] Markowitz -> [LLM] interpretar -> [A2UI] tela de resultado
  trocar_perfil     -> [LLM] interpretar -> [A2UI] updateDataModel (só os dados mudam)
"""

from __future__ import annotations

import time
import uuid
from dataclasses import asdict, dataclass, field

from pydantic import BaseModel, Field, field_validator

from .a2ui import telas
from .a2ui.mensagens import apagar_superficie, atualizar_dados
from .config import obter_config
from .dados import carregar_precos
from .llm.cliente import GastoExcedido, RegistroChamada
from .llm.tarefas import (EMPRESAS, compor_painel, entender_pedido, interpretacao_por_regras,
                          interpretar_carteira, painel_por_regras)
from .markowitz import ResultadoOtimizacao, otimizar


# ------------------------------------------------------------------ estado da conversa

@dataclass
class Sessao:
    id: str
    resultado: ResultadoOtimizacao | None = None
    perfil: str = "moderado"
    valor: float = 50000.0
    horizonte: int = 5
    superficies: set[str] = field(default_factory=set)
    paineis: int = 0
    ultimo_dados: dict | None = None


SESSOES: dict[str, Sessao] = {}
CARTEIRAS_CSV: dict[str, str] = {}


def sessao(id_: str | None) -> Sessao:
    id_ = id_ or uuid.uuid4().hex[:8]
    return SESSOES.setdefault(id_, Sessao(id_))


@dataclass
class Passo:
    quem: str  # "LLM", "Python" ou "A2UI"
    etapa: str
    detalhe: str
    ms: int = 0


@dataclass
class Resposta:
    sessao: str
    mensagens: list[dict] = field(default_factory=list)
    fala: str = ""
    passos: list[Passo] = field(default_factory=list)
    chamadas_llm: list[RegistroChamada] = field(default_factory=list)

    def como_dict(self) -> dict:
        return {"sessao": self.sessao, "mensagens": self.mensagens, "fala": self.fala,
                "passos": [asdict(p) for p in self.passos],
                "chamadas_llm": [asdict(c) for c in self.chamadas_llm],
                "custo_usd": round(sum(c.custo_usd for c in self.chamadas_llm), 6)}


class EntradaOtimizacao(BaseModel):
    """Contexto da action `otimizar_carteira`. O que vem do navegador é validado como qualquer input."""

    perfil: list[str] = Field(min_length=1)
    ativos: list[str] = Field(min_length=2, max_length=10)
    horizonte_anos: float = Field(ge=1, le=50)
    valor: float = Field(gt=0, le=1e9)

    @field_validator("valor", mode="before")
    @classmethod
    def texto_para_numero(cls, v):
        if isinstance(v, str):
            v = v.replace("R$", "").replace(".", "").replace(",", ".").strip() or "0"
        return v


# ------------------------------------------------------------------ utilidades

def _abrir(resp: Resposta, s: Sessao, msgs: list[dict]) -> None:
    """Abre (ou reabre) superfícies, apagando a anterior de mesmo id."""
    for m in msgs:
        sid = m.get("createSurface", {}).get("surfaceId")
        if sid and sid in s.superficies:
            resp.mensagens.append(apagar_superficie(sid))
        if sid:
            s.superficies.add(sid)
        resp.mensagens.append(m)


def _cronometro():
    inicio = time.perf_counter()
    return lambda: int((time.perf_counter() - inicio) * 1000)


def _fatos(res: ResultadoOtimizacao, perfil: str, s: Sessao) -> dict:
    """O pacote de fatos que o LLM recebe. Tudo que ele pode citar está aqui."""
    c = res.carteira_do_perfil(perfil)
    pesos_pct = {a: round(p * 100, 1) for a, p in sorted(c.pesos.items(), key=lambda kv: -kv[1])}
    top2 = round(sum(sorted(pesos_pct.values(), reverse=True)[:2]), 1)
    fatos = {
        "perfil": perfil,
        "periodo": res.periodo,
        "pregoes": res.pregoes,
        "valor_investido_reais": s.valor,
        "horizonte_anos": s.horizonte,
        "taxa_livre_risco_pct": round(res.taxa_livre_risco * 100, 1),
        "carteira": {"nome": c.nome, "retorno_pct": round(c.retorno * 100, 1),
                     "volatilidade_pct": round(c.volatilidade * 100, 1), "sharpe": round(c.sharpe, 2),
                     "pesos_pct": pesos_pct, "soma_dos_dois_maiores_pesos_pct": top2},
        "alternativas": {
            outro: {"nome": res.carteira_do_perfil(outro).nome,
                    "retorno_pct": round(res.carteira_do_perfil(outro).retorno * 100, 1),
                    "volatilidade_pct": round(res.carteira_do_perfil(outro).volatilidade * 100, 1)}
            for outro in telas.PERFIS if outro != perfil},
        "ativos_individuais": {a: {"retorno_pct": round(res.retorno_ativos[a] * 100, 1),
                                   "volatilidade_pct": round(res.vol_ativos[a] * 100, 1)} for a in res.ativos},
    }
    permitidos = [fatos["taxa_livre_risco_pct"], top2, 100.0, *pesos_pct.values(),
                  fatos["carteira"]["retorno_pct"], fatos["carteira"]["volatilidade_pct"]]
    for alt in fatos["alternativas"].values():
        permitidos += [alt["retorno_pct"], alt["volatilidade_pct"]]
    for ind in fatos["ativos_individuais"].values():
        permitidos += [ind["retorno_pct"], ind["volatilidade_pct"]]
    fatos["_numeros_permitidos_pct"] = permitidos
    return fatos


def _interpretar(resp: Resposta, res: ResultadoOtimizacao, perfil: str, s: Sessao) -> tuple[str, str]:
    """Chama o LLM; se der errado, cai no texto por regras. Devolve (markdown, nota para o rodapé)."""
    fatos = _fatos(res, perfil, s)
    t = _cronometro()
    try:
        interp, reg = interpretar_carteira(fatos)
        resp.chamadas_llm.append(reg)
        if reg.offline:
            nota = "Interpretação: modo offline (regras fixas, sem LLM)"
        elif reg.cache:
            nota = f"Interpretação: {reg.modelo} (cache, US$ 0)"
        else:
            nota = (f"Interpretação: {reg.modelo} · {reg.tokens_entrada + reg.tokens_saida} tokens · "
                    f"US$ {reg.custo_usd:.5f} · números conferidos")
        resp.passos.append(Passo("LLM", "interpretar_carteira",
                                 f"{reg.modelo}; tentativas: {reg.tentativas}; números conferidos com os fatos", t()))
        return interp.como_markdown(), nota
    except GastoExcedido as exc:
        motivo = str(exc)
    except Exception as exc:  # validação falhou duas vezes, rede, provedor...
        motivo = f"LLM rejeitado ({str(exc)[:120]})"
    resp.passos.append(Passo("Python", "plano B", f"{motivo}; texto gerado por regras", t()))
    return interpretacao_por_regras(fatos).como_markdown(), f"Interpretação por regras ({motivo})"


def _rodape(nota: str) -> str:
    base = carregar_precos()
    return (f"Dados: {base.descricao}. Taxa livre de risco: CDI acumulado na janela comum. {nota}. "
            "Simulação educacional, não é recomendação de investimento.")


# ------------------------------------------------------------------ pontos de entrada

def iniciar(sessao_id: str | None) -> Resposta:
    s = sessao(sessao_id)
    resp = Resposta(s.id)
    universo = carregar_precos().tickers
    _abrir(resp, s, telas.tela_perfil(universo, EMPRESAS))
    resp.passos.append(Passo("A2UI", "createSurface", "formulário de perfil (molde do servidor)"))
    # A fala é para o cliente: nada de provedor ou modelo aqui (isso fica nos bastidores).
    resp.fala = ("Olá! Me conte com suas palavras o que você quer investir. Por exemplo: "
                 "\"sou moderado, tenho 50 mil para 5 anos e quero Itaú, Vale e WEG\".")
    return resp


def mensagem(sessao_id: str, texto: str) -> Resposta:
    s = sessao(sessao_id)
    resp = Resposta(s.id)
    universo = carregar_precos().tickers
    t = _cronometro()
    try:
        pedido, reg = entender_pedido(texto, universo)
    except GastoExcedido as exc:
        resp.fala = str(exc)
        return resp
    except Exception as exc:
        resp.fala = f"Não consegui entender o pedido agora ({str(exc)[:300]}). Use o formulário."
        return resp
    resp.chamadas_llm.append(reg)
    resp.passos.append(Passo("LLM", "entender_pedido",
                             f"intenção = {pedido.intencao}; ativos = {pedido.ativos}; perfil = {pedido.perfil}", t()))
    resp.fala = pedido.resposta_curta
    if pedido.ativos_nao_reconhecidos:
        resp.fala += f" Não tenho no universo: {', '.join(pedido.ativos_nao_reconhecidos)}."

    if pedido.intencao == "montar_carteira":
        # O agente não clica por você: ele PREENCHE o formulário (updateDataModel) e você confere.
        campos = {"/perfil": [pedido.perfil] if pedido.perfil else None,
                  "/ativos": pedido.ativos or None,
                  "/horizonte_anos": pedido.horizonte_anos,
                  "/valor": str(int(pedido.valor_investido)) if pedido.valor_investido else None}
        for caminho, valor in campos.items():
            if valor is not None:
                resp.mensagens.append(atualizar_dados("perfil", valor, caminho))
        resp.passos.append(Passo("A2UI", "updateDataModel",
                                 f"{len(resp.mensagens)} campos do formulário preenchidos pelo agente"))
        resp.fala = ("Preenchi o formulário ao lado com o que entendi. Confira, ajuste se precisar e clique em "
                     "Calcular minha carteira." + resp.fala[len(pedido.resposta_curta):])

    elif pedido.intencao == "comparar_perfis":
        ativos = pedido.ativos if len(pedido.ativos) >= 2 else (s.resultado.ativos if s.resultado else
                                                                 ["PETR4", "VALE3", "ITUB4", "WEGE3", "BOVA11"])
        t = _cronometro()
        res = otimizar(carregar_precos().precos, ativos, peso_max=obter_config().peso_maximo)
        resp.passos.append(Passo("Python", "Markowitz (SLSQP)", f"3 carteiras para {ativos}", t()))
        _abrir(resp, s, telas.tela_comparacao(res))
        resp.passos.append(Passo("A2UI", "createSurface", "comparação montada por molde (macro)"))

    elif pedido.intencao == "pergunta_livre":
        if not s.ultimo_dados:
            resp.fala = "Primeiro otimize uma carteira; depois eu monto painéis sobre ela."
            return resp
        _painel_livre(resp, s, texto)

    return resp


def _painel_livre(resp: Resposta, s: Sessao, pergunta: str) -> None:
    dados = s.ultimo_dados
    caminhos = telas.caminhos_para_o_llm(dados)
    resumo = (f"Carteira atual: {dados['carteira']['nome']} (perfil {dados['perfil']}). "
              f"Ativos: {', '.join(dados['ativos'])}.")
    t = _cronometro()
    try:
        painel, reg = compor_painel(pergunta, resumo, caminhos,
                                    lambda p: telas.validar_painel(p, set(caminhos)))
        resp.chamadas_llm.append(reg)
        resp.passos.append(Passo("LLM", "compor_painel",
                                 f"{reg.modelo} escreveu {len(painel.componentes)} componentes A2UI; "
                                 f"validação do catálogo: ok (tentativas: {reg.tentativas})", t()))
    except Exception as exc:
        painel = painel_por_regras(pergunta)
        resp.passos.append(Passo("Python", "plano B", f"painel do LLM rejeitado ({str(exc)[:140]}); molde fixo", t()))
    s.paineis += 1
    sid = f"painel_{s.paineis}"
    _abrir(resp, s, telas.tela_livre(sid, painel, dados))
    resp.passos.append(Passo("A2UI", "createSurface", f"{sid}: tela composta pelo agente"))
    resp.fala = painel.titulo_da_resposta


def acao(sessao_id: str, envelope: dict, origem_http: str) -> Resposta:
    s = sessao(sessao_id)
    resp = Resposta(s.id)
    act = envelope.get("action", {})
    nome, ctx = act.get("name"), act.get("context", {})
    resp.passos.append(Passo("A2UI", f"action recebida: {nome}", f"contexto = {ctx}"))

    if nome == "otimizar_carteira":
        try:
            entrada = EntradaOtimizacao.model_validate(ctx)
        except Exception as exc:
            resp.fala = f"Dados do formulário inválidos: {exc.errors()[0]['msg'] if hasattr(exc, 'errors') else exc}"
            return resp
        s.perfil = entrada.perfil[0] if entrada.perfil[0] in telas.PERFIS else "moderado"
        s.valor, s.horizonte = entrada.valor, int(entrada.horizonte_anos)
        t = _cronometro()
        cfg = obter_config()
        s.resultado = otimizar(carregar_precos().precos, entrada.ativos, peso_max=cfg.peso_maximo)
        resp.passos.append(Passo("Python", "Markowitz (SLSQP)",
                                 f"{len(entrada.ativos)} ativos, {len(s.resultado.fronteira)} pontos de fronteira, "
                                 f"{len(s.resultado.nuvem)} carteiras de Monte Carlo", t()))
        md, nota = _interpretar(resp, s.resultado, s.perfil, s)
        link = _registrar_csv(s, origem_http)
        s.ultimo_dados = telas.dados_resultado(s.resultado, s.perfil, s.valor, md, _rodape(nota), link)
        _abrir(resp, s, telas.tela_resultado(s.ultimo_dados))
        resp.passos.append(Passo("A2UI", "createSurface", "tela de resultado (componentes + dados em 1 mensagem)"))
        resp.fala = "Pronto. Use os botões para ver os outros perfis ou me faça uma pergunta sobre a carteira."

    elif nome == "trocar_perfil":
        if not s.resultado:
            resp.fala = "Otimize uma carteira primeiro."
            return resp
        s.perfil = ctx.get("perfil", "moderado")
        md, nota = _interpretar(resp, s.resultado, s.perfil, s)
        novos = telas.dados_resultado(s.resultado, s.perfil, s.valor, md, _rodape(nota),
                                      _registrar_csv(s, origem_http))
        s.ultimo_dados = novos
        for caminho, valor in (("/titulo", novos["titulo"]), ("/carteira", novos["carteira"]),
                               ("/grafico/selecionada", s.perfil), ("/interpretacao_md", novos["interpretacao_md"]),
                               ("/rodape", novos["rodape"]), ("/links", novos["links"])):
            resp.mensagens.append(atualizar_dados("resultado", valor, caminho))
        resp.passos.append(Passo("A2UI", "updateDataModel",
                                 "mesmos componentes, dados novos: nada da tela foi reenviado"))
        resp.fala = f"Mostrando a carteira {telas.NOME_PERFIL[s.perfil]}."
    else:
        resp.fala = f"Ação desconhecida: {nome}"
    return resp


def _registrar_csv(s: Sessao, origem_http: str) -> str:
    c = s.resultado.carteira_do_perfil(s.perfil)
    linhas = ["ativo;peso;valor_reais"] + [f"{a};{p:.4f};{p * s.valor:.2f}".replace(".", ",")
                                          for a, p in sorted(c.pesos.items(), key=lambda kv: -kv[1])]
    linhas += ["", f"retorno_anual;{c.retorno:.4f}".replace(".", ","),
               f"volatilidade_anual;{c.volatilidade:.4f}".replace(".", ","), f"sharpe;{c.sharpe:.3f}".replace(".", ",")]
    chave = f"{s.id}-{s.perfil}"
    CARTEIRAS_CSV[chave] = "\n".join(linhas)
    return f"{origem_http.rstrip('/')}/api/carteiras/{chave}/csv"
