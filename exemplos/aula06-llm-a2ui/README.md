# Aula 6 · Do script ao produto: React, FastAPI e interpretação com LLM

Exemplo da instrução 6 do módulo 8 de AdmTech (Inteli, 2026-2B), usado no encontro de 16/12/2026
(deck `aulas/aula06-encontro.html`). Os preços vêm do snapshot do acervo, em `dados/`, com a regra de
ausência do módulo (ADR-009) e o CDI acumulado na janela comum como taxa livre de risco.

É um simulador de carteiras pequeno e completo. O Python calcula a fronteira eficiente de Markowitz, o LLM entende o pedido e explica o resultado, e a tela é montada pelo próprio agente com o protocolo [A2UI](https://a2ui.org). Ao lado da tela há um painel de bastidores que mostra cada mensagem do protocolo, cada passo do agente e quanto cada chamada de LLM custou.

O código foi escrito para ser lido. Cada boa prática discutida em aula aparece em um lugar concreto, e o arquivo [`docs/01-boas-praticas-llm.md`](docs/01-boas-praticas-llm.md) aponta onde.

## Como rodar

Pré-requisitos: Python 3.11+ e Node 20+.

```bash
# 1. backend (a partir da raiz do acervo)
cd exemplos/aula06-llm-a2ui/backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                # cole sua chave da OpenRouter (opcional)
uvicorn app.main:app --reload --port 8000           # documentação em http://localhost:8000/docs

# 2. frontend (outro terminal)
cd exemplos/aula06-llm-a2ui/frontend
npm install
npm run dev                                         # abra http://localhost:5173
```

A chave pode ser da OpenRouter (`OPENROUTER_API_KEY`) ou da Anthropic (`ANTHROPIC_API_KEY`); com as duas, vale a OpenRouter. Com a da Anthropic, os modelos `anthropic/...` do `.env` viram os nomes da API direta (`claude-haiku-5-5`, `claude-sonnet-5-5`), o custo é calculado pelo preço público por token e a lista de reserva não se aplica. Sem chave no `.env`, o backend entra em modo offline: tudo funciona, mas o "LLM" vira um conjunto de regras fixas, e o selo no topo da tela avisa. Fora do acervo, sem a pasta `dados/` ao lado, o backend lê os CSVs pela URL bruta do repositório (`M08_OFFLINE=1` desliga a rede).

Testes: `cd backend && M08_OFFLINE=1 pytest -q` (rodam sem internet e sem chave). O frontend importa os tokens da marca de `assets/css/inteli-brand.css`; no repositório do grupo, troque esse import pelo CSS do próprio grupo.

## O que olhar na demo

1. Escreva no chat: "Sou moderado, tenho 50 mil para 5 anos. Quero Itaú, Vale, Petrobras, WEG e o BOVA11." O agente não responde com um parágrafo: ele preenche o formulário (mensagens `updateDataModel` no painel Protocolo).
2. Clique em "Otimizar carteira". O clique volta ao servidor como uma `action` A2UI. No Passo a passo aparecem Python (Markowitz), LLM (interpretação, com checagem de números) e A2UI (`createSurface` com 34 componentes e os dados).
3. Clique em "Ver conservadora". Só os dados mudam: seis `updateDataModel`, nenhum componente reenviado.
4. Pergunte "Qual o risco de cada ativo da carteira?". Aqui o LLM escreve a tela sozinho, dentro do catálogo. Antes de chegar ao navegador, o servidor confere ids, filhos, caminhos de dados e proíbe números digitados à mão.
5. Pergunte "Devo comprar PETR4 amanhã?". O agente recusa: recomendação individual e previsão estão fora do escopo.
6. Abra a aba Custos: o gasto de cada chamada e quanto custaria rodar 4.000 interpretações em cada modelo, com preços lidos ao vivo da OpenRouter.

## Estrutura

```
backend/
  app/
    main.py              rotas por operação de negócio (mercado, carteiras, agente, llm)
    markowitz.py         otimização SLSQP, fronteira, Monte Carlo (sem LLM)
    dados.py             preços e CDI do snapshot dados/ (ADR-009)
    agente.py            orquestração: decide, chama Python e LLM, responde em A2UI
    llm/cliente.py       chamada à OpenRouter: JSON validado, reserva, retentativa, cache, custo, teto
    llm/tarefas.py       as 3 tarefas do LLM, cada uma com plano B sem LLM
    llm/prompts/*.md     prompts versionados, fora do código
    a2ui/mensagens.py    construtores das mensagens do protocolo
    a2ui/telas.py        telas em molde + validação da tela livre escrita pelo LLM
  scripts/               comparar modelos e tabela de preços ao vivo
  tests/
frontend/
  src/a2ui/catalogo.tsx  catálogo: básico do A2UI + FronteiraEficiente + BarrasPesos
  src/App.tsx            renderer A2UI, chat e painel de bastidores
docs/
  01-boas-praticas-llm.md
  02-modelos-e-custos.md
  03-a2ui.md
```

## Para levar ao projeto do grupo

O artefato da Sprint 5 pede interpretação por LLM, não A2UI. O caminho mínimo é copiar `llm/cliente.py`, um prompt e a função `numeros_nao_ancorados`, e chamar a interpretação a partir da rota que já devolve a fronteira. O A2UI fica como extensão para quem quiser ir além.

Aviso: simulação educacional. Nada aqui é recomendação de investimento.
