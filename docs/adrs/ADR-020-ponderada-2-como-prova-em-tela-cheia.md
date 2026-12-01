# ADR-020: Ponderada 2 aplicada em sala como prova em tela cheia, com questões e gabarito só no banco

- **Data:** 01/12/2026
- **Status:** aceita
- **Decisores:** Prof. José Romualdo

## Contexto

O plano de 13/10/2026 previa a Ponderada 2 como autoestudo individual da semana 8 ("A carteira
ótima sobrevive fora da amostra?"), com cesta e perfil de cliente pelo último dígito do RA. Em
01/12/2026 o professor decidiu aplicá-la em sala, no formato de prova de certificação: questões
objetivas com trechos de código, uma ou duas questões com justificativa escrita, 90 minutos e meta
de nota média 6. Ele pediu controle da aplicação por uma tela de administração: iniciar a prova
para todos, ser avisado quando um aluno sai da tela cheia ou tira o foco da página, bloquear esse
aluno e liberar a volta por um botão.

O acervo já tinha o quiz ao vivo no Supabase `m08-quiz`, com a chave do professor guardada como
hash. O repositório é publicado inteiro no GitHub Pages, então nada do que o aluno não pode ler
antes da prova pode estar em arquivo versionado.

## Decisão

A Ponderada 2 é uma prova individual de 16 questões objetivas (0,5 cada) e 2 discursivas (1,0
cada), sobre as Aulas 01 a 04 e o otimizador do turno 6, aplicada em `prova/index.html`, com painel
do professor em `prova/admin.html`, sobre tabelas e funções `prova_*` do mesmo projeto Supabase;
questões, gabarito e rubricas existem só no banco e na pasta de avaliação do professor, fora do git.

## Motivações

- Sete tabelas com RLS ligado e nenhuma política: a chave publicável não lê nem escreve em tabela.
  O aluno fala com o banco por seis funções, com o identificador que recebeu ao entrar, e o
  professor por sete funções `prova_admin_*`, que conferem a chave por `quiz_chave_ok`.
- As questões só saem do banco com a sessão aberta e o participante ativo. O gabarito e a rubrica
  só saem com a chave do professor. A nota da objetiva é calculada no painel do professor, e nada
  dela chega à tela do aluno.
- O horário de término é fixado pelo relógio do servidor no início, e o banco recusa resposta
  depois dele (com 20 segundos de folga), de participante bloqueado e de quem já entregou. O
  bloqueio vale no servidor, e a tela do aluno só o reflete.
- O painel consulta a sala a cada 2 segundos e a tela do aluno bate a cada 3, por chamada direta
  ao PostgREST. Nenhuma biblioteca de CDN e nenhum canal de tempo real entram na prova, que são os
  dois pontos em que o quiz ao vivo já falhou em sala (ADR-019).
- A ordem das objetivas e das alternativas é embaralhada com o nome do aluno e a sessão como chave
  (desde 01/12/2026; antes, o identificador do participante): o mesmo nome vê a mesma ordem em
  qualquer navegador, e o professor refaz a ordem de um aluno a partir do nome.
- Os trechos de código vêm dos artefatos que os grupos entregaram nas Sprints 1 a 3, sem
  identificação do grupo, e todo número de alternativa foi conferido por execução.
- O professor lê cada resposta discursiva ao lado da rubrica antes de dar a nota, e a nota final
  só existe depois disso.

## Riscos conhecidos

- A tela cheia e o foco são controles do navegador, e a página não enxerga um segundo aparelho.
  Mitigação: o professor circula pela sala; o painel mostra quem entrou, e um nome a mais do que os
  presentes aparece na lista.
- Notificação do sistema ou programa que rouba o foco bloqueia um aluno sem culpa. Mitigação: a
  tela de entrada pede para fechar os outros programas e silenciar as notificações, a ocorrência
  fica registrada com tipo e hora, e a liberação é um clique. O número de bloqueios vai no CSV e
  não entra na nota automaticamente.
- O banco gratuito pausa por inatividade e pode cair durante a prova. Mitigação: conferir o
  projeto antes da aula; as respostas ficam também no navegador do aluno e são reenviadas quando a
  conexão volta; `prova_admin_tempo` soma minutos para todos.
- Navegador sem tela cheia (iPhone). Mitigação: a página avisa e pede um notebook.
- O aluno informa o próprio nome, sem login. Mitigação: prova presencial, com a lista da sala no
  painel.
- O teste automático simula a tela cheia e o foco, porque o Chromium sem janela não entra em tela
  cheia. Mitigação: uma sessão de ensaio no banco, com três questões sem nota, para o professor
  conferir num navegador real antes da aula.

## Consequências

- Positivas: aplicação e correção das objetivas na mesma hora; estatística de acerto por questão e
  por alternativa; componente reutilizável para outra prova, trocando a sessão e a carga do banco.
- Negativas: a atividade individualizada pelo RA, prevista para a Ponderada 2, deixa de existir;
  a prova ocupa 90 dos 120 minutos do encontro de 01/12/2026, e o conteúdo da Aula 05 que não
  couber passa para o material de apoio e o notebook; o banco ganha sete tabelas.

## ADRs relacionadas

- ADR-004 (sala de aula invertida), ADR-016 (banco da sala e gabarito fora do git), ADR-019
  (falhas do quiz ao vivo por tempo real), ADR-002 (posição original da Ponderada 2).
