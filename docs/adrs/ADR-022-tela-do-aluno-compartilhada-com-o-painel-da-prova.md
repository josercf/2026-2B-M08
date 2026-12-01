# ADR-022: Tela do aluno compartilhada com o painel da prova, por miniaturas e WebRTC

- **Data:** 01/12/2026
- **Status:** aceita
- **Decisores:** Prof. José Romualdo

## Contexto

Na prova em tela cheia (ADR-020) o painel sabe se a janela do aluno está em tela cheia e em foco,
e mais nada. Um segundo monitor, uma janela sobreposta ou um programa que não tira o foco do
navegador ficam invisíveis. O professor pediu para ver a tela dos alunos no navegador dele durante
a prova, e sugeriu WebRTC. Os alunos autorizam a captura.

O site é estático, o banco é o Supabase do quiz ao vivo, consultado por funções a cada poucos
segundos, e não existe servidor de mídia nem de retransmissão (TURN). A rede da sala não foi
medida: se o Wi-Fi isolar os clientes entre si, uma conexão direta entre dois notebooks não fecha.

## Decisão

O navegador do aluno captura a tela inteira com `getDisplayMedia` e envia ao banco uma miniatura
a cada 10 segundos; quando o professor clica em um aluno, a imagem desse aluno passa a ir maior, a
cada 3 segundos, e o painel tenta o vídeo ao vivo por WebRTC, com a sinalização pelo mesmo banco.

## Motivações

- A miniatura passa pelo banco, pelo mesmo caminho das respostas, e funciona em qualquer rede em
  que a prova funciona. O vídeo ao vivo depende de conexão direta entre dois navegadores, que a
  rede pode negar. A miniatura é a base e o vídeo é o ganho quando a rede permite.
- A sinalização do WebRTC (uma oferta e uma resposta, com os candidatos já dentro do SDP) cabe em
  duas colunas de texto e na consulta periódica que a prova já faz. Não entra canal em tempo real
  nem biblioteca.
- O banco guarda só a última imagem de cada participante, e apaga todas quando o painel consulta
  uma sessão encerrada. A prova não cria um arquivo de imagens das telas dos alunos.
- A captura é pedida no clique de entrada, antes da tela cheia, porque o seletor do navegador tira
  a página da tela cheia e do foco. Com a prova aberta isso seria uma ocorrência.
- Quem não consegue compartilhar faz a prova assim mesmo e aparece no painel como "sem tela". Uma
  permissão de sistema que falha em um notebook não pode impedir o início da prova de todos.
- Parar o compartilhamento com a prova aberta é ocorrência, como sair da tela cheia: bloqueia, e o
  professor libera.
- A página recusa janela ou aba quando o navegador informa o tipo de superfície, e pede "Tela
  inteira" de novo.

## Riscos conhecidos

- No macOS o navegador precisa da permissão de Gravação de Tela do sistema, e concedê-la costuma
  exigir reiniciar o navegador. Mitigação: o aluno entra sem a tela, o painel conta os "sem tela",
  e o botão de compartilhar continua na tela de espera.
- A rede pode impedir a conexão direta do vídeo ao vivo. Mitigação: a observação de um aluno mostra
  de imediato a imagem maior a cada 3 segundos, e o vídeo substitui a imagem só quando conecta.
- O vídeo ao vivo usa um servidor STUN público para descobrir endereços. Mitigação: só a descoberta
  de endereço passa por ele; sem ele, a conexão ainda fecha entre notebooks da mesma rede.
- A tela compartilhada pode mostrar notificação ou conteúdo pessoal do aluno. Mitigação: as regras
  da prova avisam antes da entrada, a imagem só é lida com a chave do professor, e nada fica
  guardado depois do encerramento.
- Com dois monitores o aluno compartilha um só. Mitigação: nenhuma na página; o professor vê na
  miniatura qual tela foi compartilhada.
- A miniatura de 560 pixels mostra o que está na tela, sem deixar ler texto pequeno. Mitigação: a
  observação de um aluno usa 1.100 pixels.
- Cada miniatura regrava uma linha com cerca de 40 kB. Mitigação: uma linha por participante, com
  limpeza automática do banco; o painel só baixa imagens com a aba "Telas" aberta, e só as novas.

## Consequências

- Positivas: o professor vê a tela de cada aluno e identifica quem não compartilha; a ocorrência
  "parou de compartilhar a tela" entra no mesmo fluxo de bloqueio e liberação.
- Negativas: uma tabela e cinco funções a mais no banco; um passo a mais na entrada do aluno; o
  ensaio em navegador real passa a incluir a permissão de captura.

## ADRs relacionadas

- ADR-020 (prova em tela cheia), ADR-021 (comprovante de respostas).
