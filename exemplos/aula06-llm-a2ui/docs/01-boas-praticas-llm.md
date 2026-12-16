# Boas práticas de LLM dentro de um produto

O LLM aqui é uma peça do software, como o banco de dados ou a API de cotações. Ele tem custo por uso, erra de vez em quando e às vezes fica fora do ar. Cada prática abaixo responde a um desses problemas e aponta onde está no código.

## 1. O LLM não faz conta

Retorno, volatilidade, Sharpe e pesos saem de `markowitz.py`, com SciPy e testes. O LLM recebe esses números prontos em um bloco de FATOS e só interpreta. Um modelo de linguagem prevê texto; ele não executa a álgebra da matriz de covariância. Quando "calcula", às vezes acerta e às vezes inventa, e ninguém percebe de cara.

Onde: `agente._fatos()` monta o pacote; `prompts/interpretar_carteira_v1.md` proíbe números fora dele.

## 2. Confira o que o LLM devolveu

A função `numeros_nao_ancorados` lê todo percentual do texto gerado e compara com a lista de números permitidos. Se aparecer um 33,3% que o otimizador nunca produziu, a resposta é recusada. Simples, barato e pega a alucinação mais perigosa deste produto: um número falso com cara de verdadeiro.

Onde: `llm/tarefas.py` e o teste `test_checagem_de_numeros_pega_alucinacao`.

## 3. Peça JSON e valide com Pydantic

Texto livre é difícil de usar em código. As três tarefas pedem saída estruturada (`response_format` com JSON Schema) e o resultado passa por um modelo Pydantic. Campo faltando, tipo errado ou texto longo demais vira erro de validação, não bug na tela.

Onde: classes `Pedido`, `Interpretacao` e `Painel` em `llm/tarefas.py`.

## 4. Uma segunda chance, com o erro explicado

Se a validação falha, o cliente devolve ao modelo a mensagem de erro e pede a correção. Uma vez só. Se falhar de novo, o código desiste e usa o plano B. No teste com um provedor simulado, a primeira resposta inventou um número e a segunda passou.

Onde: laço `for tentativa in (1, 2)` em `llm/cliente.py`.

## 5. O que dá para consertar com código, conserte com código

Se o modelo devolve um ticker fora do universo, não pagamos outra chamada para ele corrigir: o código move o ticker para "não reconhecidos". Reserve o LLM para o que exige linguagem.

Onde: final de `entender_pedido()`.

## 6. Sempre um plano B sem LLM

Toda tarefa tem uma versão por regras: extração com expressões regulares, interpretação montada por molde, painel escolhido por palavra-chave. Fica pior, mas o produto não quebra quando a rede cai, o saldo acaba ou o provedor sai do ar. Também é o que roda no modo offline.

Onde: `_pedido_offline`, `interpretacao_por_regras` e `painel_por_regras`.

## 7. A chave mora no servidor

O navegador só conversa com `/api`. A chave fica no `.env` do backend, que está no `.gitignore`. Chave no front é chave publicada: qualquer pessoa abre o DevTools e copia.

Onde: `config.py`, `vite.config.ts` (proxy) e `.env.example`.

## 8. Custo medido, limitado e reaproveitado

Cada chamada entra em um livro-caixa com modelo, tokens, US$ e latência (a OpenRouter devolve o custo em `usage.cost`). Há um teto de gasto por execução do servidor. Pergunta repetida sai do cache, a custo zero.

Onde: `Livro`, `TETO_GASTO_USD` e `_CACHE` em `llm/cliente.py`; aba Custos na tela.

## 9. Modelo de reserva e retentativa

A requisição manda uma lista `models`: se o primeiro modelo falhar, a OpenRouter tenta o próximo. Erros 429 e 5xx esperam e tentam de novo, com espera crescente.

Onde: `_post_com_retentativa()` e `MODELOS_RESERVA` no `.env`.

## 10. Prompt é código: versione

Os prompts estão em arquivos `.md` com versão no nome. Mudou o prompt, muda a versão, e o comportamento pode ser comparado. Temperatura baixa (0 a 0,3) porque aqui queremos consistência, não criatividade.

Onde: `llm/prompts/`.

## 11. Escopo explícito

O agente sabe dizer não. Recomendação de compra de um papel e previsão de preço ficam fora do escopo, e toda tela traz o aviso de simulação educacional.

Onde: intenção `fora_do_escopo` em `prompts/entender_pedido_v1.md`.

## Para discutir com os grupos

Em qual dessas práticas o projeto de vocês está hoje? Qual seria a primeira a implementar até sexta? Na maioria dos casos, a resposta mais barata é a 2 (checar números) seguida da 6 (plano B).
