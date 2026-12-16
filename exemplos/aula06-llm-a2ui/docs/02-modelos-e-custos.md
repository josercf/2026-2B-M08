# Modelos e custos de LLM

## Como o preço é formado

Você paga por token, a unidade de texto que o modelo lê e escreve (em português, algo entre 3 e 4 caracteres por token). O preço vem em dólares por milhão de tokens e tem duas partes:

- entrada: tudo que você manda (instruções do sistema, os FATOS, o histórico da conversa);
- saída: o que o modelo escreve. Custa de 4 a 5 vezes mais que a entrada na maioria dos modelos.

Detalhes que mudam a conta:

- Modelos com raciocínio ("reasoning") gastam tokens pensando antes de responder, e esses tokens são cobrados como saída.
- Entrada repetida pode sair mais barata com cache do provedor (o mesmo prompt de sistema em toda chamada, por exemplo).
- As variantes `:batch` da OpenRouter custam metade, mas a resposta não é imediata. Servem para processar lotes, não para tela.
- Modelos `:free` não cobram, mas têm limite de requisições e fila. Bons para testar, arriscados para a apresentação.

A conta de uma chamada: `tokens_entrada × preço_entrada + tokens_saída × preço_saída`.

## Quanto custa a nossa interpretação

Premissa do case de créditos do módulo: 2.000 tokens de entrada e 800 de saída por chamada, cerca de 4.000 chamadas na turma.

Preços lidos da API pública da OpenRouter em 15/12/2026 (US$ por milhão de tokens):

| Modelo | Entrada | Saída | 1 chamada | 4.000 chamadas |
|---|---:|---:|---:|---:|
| z-ai/glm-5.3:free | 0 | 0 | 0 | 0 (com limite de uso) |
| deepseek/deepseek-v4.1-flash | 0,05 | 0,48 | US$ 0,00048 | US$ 1,94 |
| anthropic/claude-haiku-5.5 | 0,10 | 0,50 | US$ 0,00060 | US$ 2,40 |
| openai/gpt-6-luna | 0,10 | 0,50 | US$ 0,00060 | US$ 2,40 |
| google/gemini-3.8-flash | 0,825 | 4,125 | US$ 0,00495 | US$ 19,80 |
| anthropic/claude-sonnet-5.5 | 2,00 | 10,00 | US$ 0,01200 | US$ 48,00 |
| anthropic/claude-opus-5.5 | 4,00 | 20,00 | US$ 0,02400 | US$ 96,00 |
| google/gemini-4-carbon | 4,00 | 20,00 | US$ 0,02400 | US$ 96,00 |
| anthropic/claude-fable-5.2 | 8,00 | 40,00 | US$ 0,04800 | US$ 192,00 |
| openai/gpt-6.3-astra | 8,00 | 40,00 | US$ 0,04800 | US$ 192,00 |

Entre o mais barato pago e o mais caro da lista há um fator de 100. O teto aprovado para a turma inteira é de US$ 20: cabe com folga em um modelo econômico e não cabe em nenhum modelo de topo.

Esses preços mudam toda semana. Não copie a tabela para o código: rode `python scripts/precos_modelos.py` ou abra a aba Custos da demo, que consulta ao vivo.

## "Qual é o melhor modelo?"

Depende de quem mede. Os rankings públicos medem coisas diferentes:

- Artificial Analysis aplica uma bateria fixa de testes e publica um índice de inteligência, além de preço e velocidade. Na consulta de 15/12/2026, o topo do índice tinha Claude Fable 5.2 e, logo atrás, Gemini 4 Carbon.
- LMArena mede preferência humana em comparações às cegas entre duas respostas.
- O ranking da OpenRouter mede uso: quais modelos as pessoas mais chamam, o que mistura qualidade, preço e hábito.

Nenhum deles mede a sua tarefa. Para interpretar uma carteira em português, sem inventar número, um modelo barato costuma bastar. Para o agente escrever uma tela inteira em A2UI, que exige seguir um schema longo, vale um modelo mais forte. Por isso o repositório usa dois: `MODELO_PADRAO` (barato) e `MODELO_UI_LIVRE` (mais capaz).

A regra prática: o melhor modelo é o mais barato que passa no seu teste.

## Fazendo o teste

`scripts/comparar_modelos.py` roda a mesma interpretação em vários modelos e mostra, para cada um, quantas respostas passaram na checagem de números, tokens, custo e tempo. É uma avaliação em miniatura, e é ela que deveria decidir o modelo do grupo, não o ranking.

```bash
python scripts/comparar_modelos.py --repeticoes 3
```

Leitura da tabela: descarte quem reprovou na checagem, depois escolha o mais barato entre os que sobraram. Se dois empatam no custo, olhe a latência: o usuário espera a resposta na frente da tela.

## Fontes

- Preços e parâmetros suportados: API pública da OpenRouter, https://openrouter.ai/api/v1/models (consultada em 15/12/2026)
- Custo por chamada no retorno da API: https://openrouter.ai/docs/use-cases/usage-accounting
- Ranking de modelos: https://artificialanalysis.ai/leaderboards/models
- Case de créditos OpenRouter do módulo M08 (documento interno da coordenação)
