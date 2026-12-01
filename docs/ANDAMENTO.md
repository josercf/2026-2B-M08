# Andamento do acervo

Estado atual do repositório, para quem estiver retomando o trabalho. Fonte: o plano
`docs/superpowers/plans/2026-09-17-fundacao-e-aula01.md`, de 16 tarefas, que cobre a fundação do
acervo e a Aula 01 como padrão-ouro das cinco aulas restantes. O design que originou o plano está
em `docs/superpowers/specs/2026-09-17-modulo-08-admtech-computacao-design.md`.

Suíte de testes em 13/10/2026: **todos passando** (a contagem exata sai do comando abaixo). Nessa
data também passaram `check_brand.py`, `check_links.py`, `check_slides.py` e `check_widgets.py` nos
sete decks (o fixture do tema e as seis aulas), os seis notebooks com `M08_OFFLINE=1` e o PDF real
de cada aula, com uma página por slide e o pôster no lugar de cada vídeo. Para conferir a contagem em
qualquer momento:

```bash
.venv/bin/python -m pytest tools/tests -q
```

## Pronto

**Base visual e validadores** (`assets/css/`, `assets/img/`, `assets/js/`, `aulas/_fixture-tema.html`,
`tools/check_brand.py`, `tools/check_slides.py`, `tools/check_links.py`). Tokens da marca, tema do
deck, CSS de impressão, estilo das páginas de leitura, portal, logo em três versões, grafismo
isométrico, quiz, zoom e exportação em PDF, mais os três validadores e a suíte de teste deles. O
`check_links.py` aponta para `josercf/2026-2B-M08` e os dois validadores ignoram `.venv`. Origem
arquivo por arquivo na ADR-001.

**Cronômetro e escolha da Formação GitLab** (`assets/js/inteli-cronometro.js`,
`assets/js/inteli-escolha.js`, blocos de `assets/css/inteli-theme.css`,
`assets/css/inteli-portal.css` com o contraste corrigido, `assets/js/inteli-print.js` revelando
também o gabarito da escolha). O `tools/tests/test_componentes_ativos.py` mede o estado pós-clique
por `getComputedStyle`, e a mutação que rebaixa a especificidade de `.escolha-opcoes li.revelada`
foi vista reprovando esse teste.

**Paleta para scripts Python** (`tools/paleta.py`). Resolve os tokens de
`assets/css/inteli-brand.css`, com `var(--outro)` encadeado, para figuras e animações pedirem cor
por nome.

**Dados do case versionados** (`dados/`, `tools/baixar_dados.py`, `dados/README.md`,
`tools/tests/test_dados.py`). Snapshot coletado em 17/09/2026, na janela de 02/01/2019 a
31/08/2026, com os números abaixo travados em `tools/tests/test_dados.py`.

| Item medido | Valor |
|---|---|
| Ativos da cesta de referência (B3) | 15 |
| Pregões em cada tabela de preço | 1.908 |
| Séries do Banco Central (SGS 12, 432, 433 e 1) | 4 |
| Eventos de desdobramento, grupamento e bonificação | 15 |
| Proventos registrados | 499 |
| `Adj Close` da PETR4 no primeiro pregão, em relação ao `Close` | 26,13% |
| Pregões sem cotação da GOLD11, dos quais 484 antes da primeira cotação (11/12/2020) | 485 |
| ETFs sem cotação em 24/10/2025, pregão normal da B3 | BOVA11, IVVB11 e GOLD11 |

Descartar as datas com ausência mantém 1.423 dos 1.908 pregões, tira março de 2020 da cesta
inteira e derruba a volatilidade anual da PETR4 de 39,25% para 33,41%, travados em
`tools/tests/test_aula01.py`. A regra que as aulas usam está na ADR-009.

**Contrato de vídeo das animações** (`tools/midia.py`, `tools/tests/test_midia.py`). MP4 H.264,
`yuv420p`, 1280x720, 30 quadros por segundo, sem áudio, até 60 segundos e 3 MB, com pôster PNG.
`figura()` monta a figura 1280x720 com o tema, `gravar()` escreve o MP4 e o pôster, `metadados()`
lê por `ffprobe` e `violacoes()` compara com o contrato. O teste reprova vídeo fora do contrato,
vídeo órfão e vídeo referenciado que não existe.

**Runtime e validador de widgets** (`assets/js/inteli-widgets.js`,
`assets/js/widgets/barras-horizontais.js`, `tools/check_widgets.py`,
`tools/dados_widgets_fixture.py`, `assets/data/_fixture-pregoes.json`, o slide de widget do fixture
do tema, `tools/tests/test_check_widgets.py`, `tools/tests/test_servidor.py`). O validador exige
`data-pronto="sim"` em todo widget declarado e zero erro de console, e reprova deck com widget
declarado e nenhum medido. O servidor local dos validadores passou a `ThreadingTCPServer` por causa
da preconexão especulativa do Chromium, com regressão própria.

**Documentos de planejamento** (`PLANO_DE_ENSINO.md`, `PLANEJAMENTO_AULA_A_AULA.md`,
`docs/autoestudos-por-semana.md`, `docs/revisao-planilha-2026-09-17.md`,
`tools/tests/test_planejamento.py`). As seis aulas com título exato, os sete blocos de 15 minutos
por aula com a interação nomeada que fecha cada bloco, os 12 autoestudos com título exato e tempo,
e o texto das instruções 5 e 6, dos autoestudos das semanas 8 e 9 e das colunas E, F e G de A4 e A5
pronto para lançar na planilha.

**Decisões da fundação e guias do repositório** (`docs/adrs/ADR-001` a `ADR-006`, `CLAUDE.md`,
`README.md`, este arquivo, `tools/tests/test_adrs.py`).

| ADR | Decisão |
|---|---|
| 001 | O acervo parte da base do M03 e incorpora o cronômetro e a escolha da Formação GitLab |
| 002 | O A4 entrega o otimizador numa aplicação FastAPI com página HTML/JS, o A5 fica só com a interpretação por LLM, as instruções 5 e 6 trocam de conteúdo e a Ponderada 2 vai para a semana 9 |
| 003 | Os dados do case são um snapshot versionado de 15 ativos da B3 pelo yfinance e de quatro séries do SGS do Banco Central |
| 004 | Toda aula é desenhada em três tempos de sala invertida, e o encontro abre medindo o preparo |
| 005 | Animações são MP4 H.264 geradas por matplotlib sobre `dados/`, e widgets são JavaScript puro alimentado por JSON gerado de `dados/` |
| 006 | Os arquivos das instruções de Computação se chamam `aula01` a `aula06`, na ordem em que acontecem |

**Portal** (`index.html`, `tools/tests/test_portal.py`). Um `card-aula` por instrução, agrupado
nas cinco sprints (a Sprint 3 leva as aulas 03 e 04), com título, semana, aula do módulo e resumo
de uma frase tirados do `PLANO_DE_ENSINO.md` e da spec, seção 9. Um `card-contexto` por entrega COM
(A1 a A5) e por ponderada (Sprint 3 e Sprint 5), com peso e data marcados "a confirmar". Os quatro
botões de cada aula saem desabilitados, sem `href`, porque nenhum artefato existe ainda;
`tools/tests/test_portal.py` trava as seis instruções, as cinco sprints e a regra do botão
desabilitado sem `href`.

**Automação, hook e publicação** (`.claude/settings.json`, `.claude/agents/construtor-aulas.md`,
`.claude/agents/revisor-slides.md`, `.github/workflows/validate.yml`, `.github/workflows/static.yml`,
repositório `josercf/2026-2B-M08` no GitHub). O hook `PostToolUse` dispara validadores ao editar
decks. Os agentes `construtor-aulas` e `revisor-slides` constroem e revisam aulas, incluindo
animações, widgets e preparação. O workflow `validate.yml` roda a suíte de testes e validadores no
CI. O workflow `static.yml` publica o acervo no GitHub Pages a cada push em `main`, que responde
em <https://josercf.github.io/2026-2B-M08/>. Os dois workflows completaram com êxito. Testes: **99
passando e 3 ignorados**.

**Datas e pesos oficiais da Adalove** (lidos em 13/10/2026). O `PLANO_DE_ENSINO.md`, o
`PLANEJAMENTO_AULA_A_AULA.md`, os autoestudos, o portal e os decks usam as datas da tabela abaixo.
A1 a A4 valem 3 pontos cada, o A5 vale 2 e as duas ponderadas valem 3. A review da Sprint 3 cai na
quinta 19/11/2026, por causa do feriado de 20/11, e a entrega do A3 fica na sexta 20/11/2026, 23h59,
por decisão do professor em 13/10/2026.

**As seis aulas** (construídas em 13/10/2026, sem plano próprio em `docs/superpowers/plans/`, pelo
roteiro do `PLANEJAMENTO_AULA_A_AULA.md`). Cada uma tem deck, notebook, scripts de medição, de
widgets e de animação, testes, dois widgets e duas ou três animações. A tabela mostra o que muda de
uma aula para outra.

| Aula | Data | Slides | Material e referências | Observação |
|---|---|---|---|---|
| 01 Aquisição de Dados | 20/10 (ter), S2 | 28 | prontos | revisão de 13/10/2026 aplicada: Peer Instruction sobre o `end` exclusivo do yfinance, PETR4 no Bloco 3, pôster antes do grupamento, desafio com máquina limpa e cesta do grupo; notas do professor prontas |
| 02 Pontos cegos do retorno | 05/11 (qui), S4 | 20 | prontos (da versão de 13/10) | redesenhada em 05/11/2026 (ADR-016): moeda no celular, quatro decks de grupo com ADR online e comitê; gabarito fora do repositório |
| 03 Correlação e Covariância | 10/11 (ter), S5 | 29 | prontos | matriz na janela comum dos 15 ativos (1.423 retornos) e slide do custo da janela (ADR-009); régua de correlação como heurística, com a redução de risco 50/50 de cada par |
| 04 Monte Carlo e Markowitz | 18/11 (qua), S6 | 26 | prontos | redesenhada em 17/11/2026 (ADR-018): simulador em cinco turnos, com portal, notebook, kit e tela de spec; a versão de 13/10 (25 slides, SLSQP e fronteira) segue nos arquivos `-v1` |
| 05 Validação e Robustez | 01/12 (ter), S8 | 29 | prontos | janela comum desde 04/01/2021 (1.412 retornos), treino 2023-2024, teste 2025; sobreposição das 33 janelas, anos disjuntos e custo de reotimizar (ADR-010) |
| 06 React, FastAPI e LLM | 16/12 (qua), S10 | 25 | prontos | exemplo em `exemplos/aula06-api-carteira/` (ADR-008), janela comum dos ativos pedidos |

## Aula 04 em turnos (17/11/2026)

Redesenho da Aula 04 para o encontro de 18/11/2026, pela spec
`docs/superpowers/specs/2026-11-17-aula04-simulador-em-turnos-design.md` e pelo plano
`docs/superpowers/plans/2026-11-17-aula04-simulador-em-turnos.md`, de oito tarefas. Decisão na
ADR-018.

| Peça | Onde | Teste |
|---|---|---|
| Cotações da aula (162 ativos, 718 pregões, 02/01/2024 a 13/11/2026) | `assets/data/aula04-cotacoes.json`, `exemplos/aula04-simulador/dados/` | `test_dados_aula04_simulador.py` |
| Conta do simulador em Python e em JavaScript | `tools/simulador_referencia.py`, `assets/js/simulador-nucleo.js` | `test_simulador_referencia.py`, `test_simulador_paridade.py` |
| Banco da sala | `exemplos/aula04-supabase/aula04.sql`, `assets/js/simulador-dados.js` | `test_simulador_sql.py` |
| Portal de simulação | `simulador/index.html` | `test_simulador_portal.py` |
| Notebook dos turnos 1 e 2 | `notebooks/aula04.ipynb` | `test_notebook_aula04_turnos.py` |
| Kit dos turnos 3 a 5 | `exemplos/aula04-simulador/`, `materiais/aula04-simulador.zip` | `test_kit_aula04.py` |
| Deck, tela de spec, material, referências e notas | `aulas/aula04.html`, `aulas/aula04-spec.html`, `materiais/aula04.html`, `referencias/aula04.html`, `docs/notas-do-professor/aula04.md`, `assets/css/aula04-turnos.css`, `assets/js/aula04-turnos.js`, `assets/js/aula04-spec.js` | `test_deck_aula04_turnos.py` |
| Versão de 13/10/2026 preservada | arquivos `aula04-v1` em `aulas/`, `materiais/`, `referencias/`, `notebooks/` e `docs/notas-do-professor/` | `test_aula04.py` |
| Planejamento e decisão | `PLANEJAMENTO_AULA_A_AULA.md` (Aula 04), ADR-018 | `test_planejamento.py`, `test_adrs.py` |

A tela de spec reaproveita `assets/js/inteli-adr.js`, que ganhou três atributos opcionais
(`data-pagina`, `data-rotulos` e os textos de espera); os testes da ADR online da Aula 02 seguem
passando.

Pendências deste redesenho:

- A otimização com SLSQP e a fronteira saíram do encontro. A Aula 05 reutiliza a função `otimizar`
  e o A4 depende desse conteúdo. Falta decidir se ele vira autoestudo com o material v1, abertura
  da Aula 05 ou encontro extra. A seção da Aula 05 no `PLANEJAMENTO_AULA_A_AULA.md` ainda descreve
  o que a Aula 04 anterior deixava pronto.
- O `PLANO_DE_ENSINO.md` continua listando o A4 entre as entregas que a Aula 04 alimenta.
- Ensaio do bloco 1 com o projetor, contagem das máquinas com agente funcionando e a lista dos
  ativos dos grupos dependem do professor.
- Commit e push dependem de autorização do professor, porque publicam no Pages.

## Ponderada 2 como prova em tela cheia (01/12/2026)

Decisões na ADR-020, na ADR-021 e na ADR-022. A Ponderada 2 deixou de ser autoestudo individualizado pelo RA e passou a ser
uma prova em sala, de 16 objetivas e 2 discursivas, sobre as Aulas 01 a 04.

| Peça | Onde | Teste |
|---|---|---|
| Banco da prova | `exemplos/prova-supabase/prova.sql` | `test_prova.py` |
| Camada de dados, com modo de ensaio em memória | `assets/js/inteli-prova-dados.js` | `test_prova.py` |
| Tela do aluno | `prova/index.html`, `assets/js/inteli-prova-aluno.js`, `assets/js/inteli-prova-conteudo.js` | `test_prova.py` |
| Painel do professor | `prova/admin.html`, `assets/js/inteli-prova-admin.js` | `test_prova.py` |
| Estilo | `assets/css/inteli-prova.css` | `check_brand.py` |
| Endereço curto | `p2/index.html` | `check_links.py` |
| Comprovante em PDF com SHA-256 e selo do servidor (ADR-021) | `assets/js/inteli-prova-pdf.js`, segunda parte de `exemplos/prova-supabase/prova.sql` | `test_prova.py` |
| Verificação pública do comprovante | `prova/verificar.html`, `assets/js/inteli-prova-verificar.js` | `test_prova.py` |
| Tela do aluno compartilhada: miniaturas no painel e vídeo ao vivo por WebRTC (ADR-022) | `assets/js/inteli-prova-tela.js`, aba "Telas" de `prova/admin.html`, terceira parte de `exemplos/prova-supabase/prova.sql` | `test_prova_tela.py` |

Questões, gabarito, rubricas e roteiro da aplicação ficam fora do git, na pasta de avaliação do
professor, e as questões e o gabarito também no banco.

Pendências:

- O deck e o roteiro da Aula 05 continuam com os sete blocos de 13/10/2026. Falta decidir o que
  sai do encontro com a prova ocupando 90 minutos.
- O teste automático simula a tela cheia e o foco. A conferência em navegador real é manual.

## Em andamento

Nada em andamento. Fechado em 13/10/2026:

| Etapa | Onde |
|---|---|
| Tratamento de ausência único nas seis aulas | ADR-009, `tools/retornos.py`, `tools/tests/test_retornos.py` |
| Tema: feedback de quiz, opções de escolha e botões de widget em 18px; código, cabeçalho de tabela e rótulo de widget em 16px (token `--escala-densa`); botão de exportar só com ícone no canto inferior esquerdo; vídeo trocado pelo pôster no PDF; divisor e encerramento centralizados no PDF; uma página por slide com fragments | `assets/css/`, `assets/js/inteli-print.js`, `tools/tests/test_tema_legibilidade.py` |
| Fila de 128 conexões no servidor dos validadores, que derrubava conexões com a máquina carregada | `tools/check_slides.py`, `tools/tests/test_servidor.py` |
| API da Aula 06 sem erro 500 em carteira de dois ativos | `exemplos/aula06-api-carteira/backend/carteira/otimizador.py` |
| Aula 02 redesenhada em 05/11/2026 e conduzida por `aulas/aula02.html` (ADR-016, que substitui a ADR-015); `palco/aula02/` fica no repositório sem link no portal | ADR-016, `aulas/aula02*.html`, `quiz/moeda.html`, `exemplos/aula02-supabase/` |
| Auditoria crítica de 13/10/2026, correções conceituais C-09 a C-13 e C-15 | `docs/auditorias/`, Aulas 03 a 06, ADR-010 |
| Tema no `inteli-brand-kit` vigente: cantos retos, ícones Sharp em sprite, pesos do TIP-04, título em 40px com reserva do logo, `check_brand.py` com as três regras novas | ADR-011, `tools/icones.py`, `assets/icons/`, `tools/tests/test_icones.py` |
| Práticas em camadas (até quatro passos obrigatórios, extensão rotulada, checagem e debrief) e trilha mínima de preparo em cada material, auditoria C-07 e C-08 | `aulas/`, `materiais/`, notas do professor, `tools/tests/test_praticas.py` |

Da auditoria ficam abertos: o C-14 (escopo da Aula 06, decisão do professor), o COR-04 (coral só em
elemento acionável, que exige regenerar as animações), o ensaio cronometrado das práticas com um
aluno ou monitor e o teste de projeção em sala, com a Manrope Light. A classificação de qual
autoestudo é indispensável e qual é recomendado em cada trilha mínima foi proposta no acervo e
espera a confirmação do professor. C-01, C-02 e C-03 correspondem às pendências P4, P5, P1 a P3 e P7 abaixo.

## Pendências abertas

As quatro primeiras são fontes oficiais que ainda não foram lidas. As três últimas são pendências
de conteúdo levantadas em 17/09/2026, que dependem da coordenação e não foram alteradas
unilateralmente no acervo. O texto completo, com efeito e forma de fechamento de cada uma, está no
`PLANO_DE_ENSINO.md`, seção 8, e as quatro da coordenação também em
`docs/revisao-planilha-2026-09-17.md`, seção 8.

| # | Pendência | Efeito imediato |
|---|---|---|
| P1 | Adalove do LBL 08 AdmTech 2026-2B, com datas, horários, autoestudos e pesos oficiais, não lida | toda data aparece como "a confirmar na Adalove" e o roteiro usa blocos relativos, sem hora de relógio |
| P2 | Planilha "Revisão LBL 8 AdmTech - 2026-2B" não lida, HTTP 401 sem sessão | pesos dos artefatos e numeração das aulas do módulo citados da revisão de junho de 2026 |
| P3 | Planilha de alocação de professores, coluna de ADM, não lida | o dia da semana de cada instrução é desconhecido, o que também define a folga real do A4 |
| P4 | LBL do parceiro não lido, e o projeto não tem TAPI | nome, setor e premissas sem citação direta, e a cesta de 15 ativos da B3 como referência das aulas |
| P5 | O A2 cobra matriz de correlação e de covariância, que a Instrução 3 só ensina na semana 5 | a Aula 02 avisa a turma e o material antecipa o mínimo necessário |
| P6 | O A4 vence na mesma semana da instrução que ensina a parte web | a folga real depende do dia da aula na semana 8, ainda não lido (P3) |
| P7 | O case de créditos OpenRouter (02/09/2026) ainda cita Streamlit e a Instrução 6 antiga | o documento aprovado descreve um produto que o módulo não vai mais construir |
