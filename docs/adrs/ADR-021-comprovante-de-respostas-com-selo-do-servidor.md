# ADR-021: Comprovante de respostas em PDF, com SHA-256 e selo do servidor verificável

- **Data:** 01/12/2026
- **Status:** aceita
- **Decisores:** Prof. José Romualdo

## Contexto

Na prova em tela cheia (ADR-020) o aluno entrega as respostas e sai da sala sem nenhum registro do
que marcou. O professor pediu que cada aluno receba um PDF assinado com as respostas dele e um
SHA-256 das respostas marcadas, para que os dois lados possam demonstrar depois o que foi entregue.

O site é estático e o banco é o Supabase do quiz ao vivo. Uma assinatura digital embutida no PDF
(PAdES) exige uma chave privada, e nenhuma chave privada pode ficar em página pública.

## Decisão

Ao entregar, o banco congela um selo por participante (linha canônica das respostas, SHA-256 dessa
linha e HMAC-SHA-256 com um segredo gerado e guardado só no banco); o navegador monta o PDF com as
respostas do aluno e o selo, e uma página pública de verificação refaz as contas sobre o que está
gravado.

## Motivações

- A linha canônica (`1:C;2:-;...;17:<sha256 do texto>`) é impressa no PDF, e o SHA-256 dela é uma
  conta que qualquer pessoa refaz. O aluno não depende do servidor para conferir o próprio hash.
- A assinatura cobre a sessão, o nome, o horário da entrega em UTC e o SHA-256, com um segredo que
  nenhuma função pública lê. Um PDF editado não produz assinatura válida.
- O selo é emitido na entrega e não é recalculado. A verificação compara o selo com as respostas
  gravadas agora, então uma resposta alterada no banco depois da entrega aparece como divergência.
- O PDF traz o número e o título de cada questão, a letra marcada e o texto das discursivas. Ele
  não reproduz enunciado, código nem alternativa, e não serve de cópia da prova.
- O PDF é escrito no navegador, sem biblioteca e sem CDN, com fonte de largura fixa da própria
  especificação. A prova continua sem depender de terceiro.
- A tela do aluno embaralha questões e alternativas. O PDF mostra as duas letras, a que o aluno viu
  e a de registro, e o hash usa a de registro, que é a da correção.

## Riscos conhecidos

- O selo é um HMAC, e não uma assinatura de chave pública: só o servidor verifica a assinatura.
  Mitigação: o SHA-256 da linha é verificável por qualquer pessoa, e a página de verificação é
  pública. Se for preciso assinatura que o leitor de PDF reconheça, ela pode ser gerada em lote na
  máquina do professor, a partir do CSV com o código e o SHA-256 de cada aluno.
- Quem tem acesso de administrador ao banco pode ler o segredo e reemitir um selo. Mitigação: o
  aluno guarda o PDF com o selo original, e um selo diferente para a mesma entrega denuncia a
  reemissão.
- A página de verificação mostra o nome do aluno e o horário da entrega a quem tiver o código.
  Mitigação: o código tem 80 bits e só existe no PDF do próprio aluno e no painel do professor; a
  verificação não devolve as respostas.
- Caractere fora da tabela WinAnsi sai como "?" no PDF. Mitigação: o SHA-256 de cada texto é
  calculado pelo servidor sobre o texto original, e o PDF diz isso.
- Reabrir a prova de um aluno invalida o comprovante que ele já baixou. Mitigação: a nova entrega
  emite outro, e a verificação explica o motivo quando o código não existe mais.

## Consequências

- Positivas: o aluno sai com prova do que entregou; o professor tem, no CSV, o código e o SHA-256
  de cada entrega; contestação de resposta passa a ter evidência dos dois lados.
- Negativas: duas tabelas a mais no banco (`prova_segredo` e `prova_comprovantes`); o título de cada
  questão sai da sala com o aluno.

## ADRs relacionadas

- ADR-020 (prova em tela cheia), ADR-016 (gabarito fora do git).
