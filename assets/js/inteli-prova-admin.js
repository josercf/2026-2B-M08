// Painel do professor da prova em tela cheia (prova/admin.html, ADR-020).
//
// A chave do professor é a do quiz ao vivo (localStorage 'inteli-quiz-chave',
// ou ?quiz-chave=<chave> uma vez). O painel consulta a sala a cada 2 segundos.
// Bloqueio novo toca um aviso sonoro, muda o título da aba e sobe para a faixa
// de alarme, com o botão de liberar ao lado do nome.
//
// A aba "Respostas e notas" só consulta o banco quando o professor pede: é ela
// que traz o gabarito e a rubrica. A nota da objetiva é calculada aqui, e a da
// discursiva é dada pelo professor, com a resposta e a rubrica na tela.
(function () {
  'use strict';

  var raiz = document.querySelector('.pa');
  if (!raiz) return;

  var params = new URLSearchParams(window.location.search);
  var sessao = params.get('s');
  var conteudo = window.IntelIProvaConteudo;
  var CHAVE = 'inteli-quiz-chave';
  var TITULO = document.title;
  var SEM_SINAL = 15;
  var SEM_TELA = 20;
  var LETRAS = 'ABCDEFGH';
  var ROTULOS = {
    'saiu-da-tela-cheia': 'saiu da tela cheia', 'perdeu-o-foco': 'perdeu o foco', 'aba-oculta': 'aba oculta',
    'recarregou-a-pagina': 'recarregou a página', 'parou-de-compartilhar': 'parou de compartilhar a tela',
    'liberado': 'liberado'
  };

  function $(s) { return raiz.querySelector(s); }
  function el(tag, classe, texto) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }
  function virgula(n, casas) { return Number(n).toFixed(casas === undefined ? 1 : casas).replace('.', ','); }

  var dados;
  try { dados = window.IntelIProvaDados.criar(); }
  catch (e) { $('.pa-chave .pv-erro').textContent = e.message; return; }

  $('.pa-sessao').textContent = sessao || 'sem sessão no endereço';
  if (!sessao) { $('.pa-chave .pv-erro').textContent = 'Abra com ?s=<sessão> no endereço.'; return; }

  var chave = params.get('quiz-chave') || '';
  if (chave) { try { localStorage.setItem(CHAVE, chave); } catch (e) { /* aba privada */ } }
  else { try { chave = localStorage.getItem(CHAVE) || ''; } catch (e) { chave = ''; } }

  var painel = null;
  var desvio = 0;
  var vistos = {};      // id -> número de bloqueios já avisados
  var primeira = true;
  var audio = null;

  function aviso(texto) { $('.pa-aviso').textContent = texto || ''; }

  // ------------------------------------------------------------- alarme

  function prepararSom() {
    if (audio || !(window.AudioContext || window.webkitAudioContext)) return;
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
  }
  document.addEventListener('click', prepararSom);

  function tocar() {
    if (!audio) return;
    [0, 0.25, 0.5].forEach(function (atraso) {
      var o = audio.createOscillator();
      var g = audio.createGain();
      o.type = 'square';
      o.frequency.value = 880;
      g.gain.value = 0.15;
      o.connect(g); g.connect(audio.destination);
      o.start(audio.currentTime + atraso);
      o.stop(audio.currentTime + atraso + 0.15);
    });
  }

  // -------------------------------------------------------------- sala

  function hora(iso) { return new Date(iso).toLocaleTimeString('pt-BR'); }

  function liberar(p) {
    aviso('');
    dados.liberar(chave, p.id).then(consultar, function (e) { aviso('Não foi possível liberar: ' + e.message); });
  }

  function botaoLiberar(p, texto) {
    var b = el('button', 'pv-botao pa-liberar', texto);
    b.type = 'button';
    b.dataset.id = p.id;
    b.addEventListener('click', function () { liberar(p); });
    return b;
  }

  function desenharSala() {
    var s = painel.sessao;
    var lista = painel.participantes;
    var aberta = s.estado === 'aberta';
    var nomes = { espera: 'Em espera', aberta: 'Prova em andamento', encerrada: 'Prova encerrada' };
    $('.pa-estado').textContent = nomes[s.estado] + ' · ' + s.titulo + ' · ' + s.questoes + ' questões · ' + s.duracao_min + ' min';
    $('.pa-iniciar').hidden = s.estado !== 'espera';
    $('.pa-encerrar').hidden = !aberta;
    Array.prototype.forEach.call(raiz.querySelectorAll('.pa-mais'), function (b) { b.hidden = !aberta; });

    var ativos = lista.filter(function (p) { return p.situacao !== 'entregue'; });
    var semSinal = ativos.filter(function (p) { return p.sem_sinal > SEM_SINAL; });
    var bloqueados = lista.filter(function (p) { return p.situacao === 'bloqueado'; });
    var ind = {
      sala: lista.length,
      cheia: ativos.filter(function (p) { return p.tela_cheia && p.sem_sinal <= SEM_SINAL; }).length,
      fazendo: lista.filter(function (p) { return p.situacao === 'ativo' && p.comecou && aberta; }).length,
      bloqueados: bloqueados.length,
      entregues: lista.filter(function (p) { return p.situacao === 'entregue'; }).length,
      'sem-sinal': semSinal.length,
      'sem-tela': ativos.filter(function (p) { return p.sem_sinal <= SEM_SINAL && !compartilha(p); }).length
    };
    Object.keys(ind).forEach(function (k) {
      var td = raiz.querySelector('[data-ind="' + k + '"]');
      if (!td) return;
      td.textContent = ind[k];
      if (k === 'bloqueados' || k === 'sem-sinal' || k === 'sem-tela') td.dataset.alerta = ind[k] > 0 ? 'sim' : 'nao';
    });

    // Alarme: bloqueio que ainda não foi avisado.
    var novo = false;
    lista.forEach(function (p) {
      if (p.bloqueios > (vistos[p.id] || 0)) { if (!primeira) novo = true; vistos[p.id] = p.bloqueios; }
    });
    primeira = false;
    if (novo) tocar();
    document.title = bloqueados.length ? '(' + bloqueados.length + ') BLOQUEIO · ' + TITULO : TITULO;
    var alarme = $('.pa-alarme');
    alarme.hidden = !bloqueados.length;
    var ul = $('.pa-alarme-lista');
    ul.textContent = '';
    bloqueados.forEach(function (p) {
      var li = el('li');
      var ultima = p.ocorrencias.filter(function (o) { return o.tipo !== 'liberado'; }).slice(-1)[0];
      li.appendChild(el('strong', '', p.nome));
      li.appendChild(el('span', '', ultima ? (ROTULOS[ultima.tipo] || ultima.tipo) + ' às ' + hora(ultima.em) : ''));
      li.appendChild(botaoLiberar(p, 'Liberar'));
      ul.appendChild(li);
    });

    var ordem = { bloqueado: 0, ativo: 1, entregue: 2 };
    var corpo = $('.pa-sala tbody');
    corpo.textContent = '';
    lista.slice().sort(function (a, b) {
      return (ordem[a.situacao] - ordem[b.situacao]) || a.nome.localeCompare(b.nome);
    }).forEach(function (p) {
      var tr = corpo.insertRow();
      tr.dataset.situacao = p.situacao;
      tr.dataset.id = p.id;
      tr.insertCell().textContent = p.nome;
      var situacao = p.situacao === 'ativo' ? (aberta ? (p.comecou ? 'fazendo' : 'ainda não abriu') : 'na sala') : p.situacao;
      tr.insertCell().appendChild(el('span', 'pa-selo', situacao));
      var telaTexto = p.situacao === 'entregue' ? '' :
        (p.sem_sinal > SEM_SINAL ? 'sem sinal há ' + p.sem_sinal + ' s' : (p.tela_cheia ? 'tela cheia' : 'fora da tela cheia') + (p.em_foco ? '' : ', sem foco') +
         (compartilha(p) ? '' : ', sem tela compartilhada'));
      tr.insertCell().textContent = telaTexto;
      var r = tr.insertCell(); r.className = 'pa-num'; r.textContent = p.respondidas + ' de ' + s.questoes;
      var b = tr.insertCell(); b.className = 'pa-num'; b.textContent = p.bloqueios;
      var oc = tr.insertCell(); oc.className = 'pa-ocorrencias';
      oc.textContent = p.ocorrencias.map(function (o) { return hora(o.em) + ' ' + (ROTULOS[o.tipo] || o.tipo); }).join(' · ');
      var acao = tr.insertCell();
      if (p.situacao === 'bloqueado') acao.appendChild(botaoLiberar(p, 'Liberar'));
      else if (p.situacao === 'entregue' && aberta) acao.appendChild(botaoLiberar(p, 'Reabrir'));
    });
  }

  function consultar() {
    return dados.painel(chave, sessao).then(function (p) {
      painel = p;
      desvio = Date.parse(p.sessao.agora) - Date.now();
      raiz.dataset.estado = 'painel';
      $('.pa-chave').hidden = true;
      $('.pa-painel').hidden = false;
      desenharSala();
      desenharTelas();
      if (!telasDesde && !Object.keys(telas).length) consultarTelas();
    }, function (e) {
      if (/chave/.test(e.message)) {
        chave = '';
        raiz.dataset.estado = 'chave';
        $('.pa-chave').hidden = false;
        $('.pa-painel').hidden = true;
        $('.pa-chave .pv-erro').textContent = 'Chave do professor inválida.';
      } else if (painel) aviso('Sem resposta do banco: ' + e.message);
      else $('.pa-chave .pv-erro').textContent = e.message;
    });
  }

  $('.pa-chave').addEventListener('submit', function (e) {
    e.preventDefault();
    chave = $('#pa-chave').value;
    try { localStorage.setItem(CHAVE, chave); } catch (erro) { /* aba privada */ }
    $('.pa-chave .pv-erro').textContent = '';
    consultar();
  });

  $('.pa-iniciar').addEventListener('click', function () {
    var n = painel.participantes.length;
    var cheia = painel.participantes.filter(function (p) { return p.tela_cheia; }).length;
    if (!window.confirm('Iniciar a prova agora? Na sala: ' + n + '. Em tela cheia: ' + cheia + '. O relógio de ' +
                        painel.sessao.duracao_min + ' minutos começa para todos.')) return;
    dados.iniciar(chave, sessao).then(consultar, function (e) { aviso('Não foi possível iniciar: ' + e.message); });
  });
  $('.pa-encerrar').addEventListener('click', function () {
    if (!window.confirm('Encerrar a prova para todos? Quem não entregou tem as respostas gravadas até aqui.')) return;
    dados.encerrar(chave, sessao).then(consultar, function (e) { aviso('Não foi possível encerrar: ' + e.message); });
  });
  Array.prototype.forEach.call(raiz.querySelectorAll('.pa-mais'), function (b) {
    b.addEventListener('click', function () {
      dados.tempo(chave, sessao, Number(b.dataset.min)).then(consultar, function (e) { aviso(e.message); });
    });
  });

  setInterval(function () {
    var relogio = $('.pv-relogio');
    var aberta = painel && painel.sessao.estado === 'aberta';
    relogio.hidden = !aberta;
    if (!aberta) return;
    var ms = Date.parse(painel.sessao.termina_em) - (Date.now() + desvio);
    var s = Math.max(0, Math.ceil(ms / 1000));
    function dois(n) { return (n < 10 ? '0' : '') + n; }
    var h = Math.floor(s / 3600);
    $('.pv-relogio-valor').textContent = (h ? h + ':' + dois(Math.floor((s % 3600) / 60)) : String(Math.floor(s / 60))) + ':' + dois(s % 60);
    relogio.dataset.alerta = ms <= 5 * 60000 ? 'sim' : 'nao';
  }, 500);

  // -------------------------------------------------------------- abas

  Array.prototype.forEach.call(raiz.querySelectorAll('.pa-abas [role="tab"]'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(raiz.querySelectorAll('.pa-abas [role="tab"]'), function (x) {
        x.setAttribute('aria-selected', x === b ? 'true' : 'false');
      });
      Array.prototype.forEach.call(raiz.querySelectorAll('.pa-aba'), function (a) {
        a.hidden = a.dataset.aba !== b.dataset.aba;
      });
      if (b.dataset.aba === 'respostas' && !correcao) carregar();
      if (b.dataset.aba === 'telas') consultarTelas();
    });
  });

  // ------------------------------------------------- respostas e notas

  var correcao = null;

  function mapa(lista, campo) {
    var m = {};
    lista.forEach(function (x) { m[x.ordem] = campo ? x[campo] : x; });
    return m;
  }

  // Nota de um participante: objetivas pelo gabarito, discursivas pela nota dada.
  function notaDe(p, questoes) {
    var resp = mapa(p.respostas);
    var notas = mapa(p.notas);
    var objetiva = 0, discursiva = 0, falta = 0, acertos = 0;
    questoes.forEach(function (q) {
      if (q.tipo === 'objetiva') {
        if (resp[q.ordem] && resp[q.ordem].opcao === q.correta) { objetiva += Number(q.pontos); acertos += 1; }
      } else if (notas[q.ordem]) discursiva += Number(notas[q.ordem].pontos);
      else falta += 1;
    });
    return { objetiva: objetiva, discursiva: discursiva, total: objetiva + discursiva, falta: falta, acertos: acertos };
  }

  function carregar() {
    aviso('');
    return dados.respostas(chave, sessao).then(function (r) {
      correcao = r;
      desenharRespostas();
    }, function (e) { aviso('Não foi possível ler as respostas: ' + e.message); });
  }

  function desenharRespostas() {
    var questoes = correcao.questoes;
    var quem = correcao.participantes.filter(function (p) { return p.comecou; });
    var objetivas = questoes.filter(function (q) { return q.tipo === 'objetiva'; });
    var discursivas = questoes.filter(function (q) { return q.tipo !== 'objetiva'; });

    // Notas por aluno.
    var cab = $('.pa-notas thead tr');
    cab.textContent = '';
    ['Aluno', 'Acertos', 'Objetivas'].concat(discursivas.map(function (q) { return 'Q' + q.ordem; }), ['Total', 'Bloqueios', 'Comprovante'])
      .forEach(function (t, i) { var th = el('th', i ? 'pa-num' : '', t); cab.appendChild(th); });
    var corpo = $('.pa-notas tbody');
    corpo.textContent = '';
    var soma = 0, completos = 0;
    quem.forEach(function (p) {
      var n = notaDe(p, questoes);
      var notas = mapa(p.notas);
      var tr = corpo.insertRow();
      tr.dataset.id = p.id;
      tr.insertCell().textContent = p.nome;
      [n.acertos + ' de ' + objetivas.length, virgula(n.objetiva)].concat(
        discursivas.map(function (q) { return notas[q.ordem] ? virgula(notas[q.ordem].pontos) : 'a corrigir'; }),
        [virgula(n.total) + (n.falta ? ' parcial' : ''), p.bloqueios, p.codigo || 'sem entrega']
      ).forEach(function (t) { var td = tr.insertCell(); td.className = 'pa-num'; td.textContent = t; });
      if (!n.falta) { soma += n.total; completos += 1; }
    });
    var mediaObj = quem.length ? quem.reduce(function (a, p) { return a + notaDe(p, questoes).objetiva; }, 0) / quem.length : 0;
    $('.pa-media').textContent = quem.length
      ? 'Fizeram a prova: ' + quem.length + '. Média das objetivas: ' + virgula(mediaObj, 2) +
        '. Média final dos ' + completos + ' já corrigidos: ' + (completos ? virgula(soma / completos, 2) : 'sem nota') + '.'
      : 'Ninguém abriu a prova ainda.';

    // Estatística por questão.
    var itens = $('.pa-itens tbody');
    itens.textContent = '';
    questoes.forEach(function (q) {
      var tr = itens.insertRow();
      tr.insertCell().textContent = 'Q' + q.ordem + ' · ' + (q.conteudo.titulo || '');
      tr.insertCell().textContent = q.tipo;
      var marcadas = quem.map(function (p) { return mapa(p.respostas)[q.ordem]; }).filter(Boolean);
      var r = tr.insertCell(); r.className = 'pa-num';
      var a = tr.insertCell(); a.className = 'pa-num';
      var d = tr.insertCell();
      if (q.tipo === 'objetiva') {
        var validas = marcadas.filter(function (x) { return x.opcao !== null && x.opcao !== undefined; });
        var certas = validas.filter(function (x) { return x.opcao === q.correta; }).length;
        r.textContent = validas.length;
        a.textContent = quem.length ? Math.round(100 * certas / quem.length) + '%' : '';
        d.textContent = q.conteudo.alternativas.map(function (_, i) {
          var n = validas.filter(function (x) { return x.opcao === i; }).length;
          var rotulo = LETRAS.charAt(i) + ' ' + n;
          return i === q.correta ? '[' + rotulo + ']' : rotulo;
        }).join('   ');
      } else {
        r.textContent = marcadas.filter(function (x) { return (x.texto || '').trim(); }).length;
        var dadas = quem.map(function (p) { return mapa(p.notas)[q.ordem]; }).filter(Boolean);
        a.textContent = dadas.length ? 'média ' + virgula(dadas.reduce(function (s, n) { return s + Number(n.pontos); }, 0) / dadas.length, 2) : '';
      }
    });

    // Correção das discursivas.
    var area = $('.pa-correcoes');
    area.textContent = '';
    discursivas.forEach(function (q) {
      var bloco = el('section', 'pa-correcao');
      bloco.appendChild(el('h2', '', 'Q' + q.ordem + ' · ' + (q.conteudo.titulo || '') + ' · vale ' + virgula(q.pontos)));
      var enunciado = el('p');
      conteudo.linha(enunciado, q.conteudo.enunciado);
      bloco.appendChild(enunciado);
      if (q.rubrica) bloco.appendChild(el('p', 'pa-rubrica', q.rubrica));
      quem.forEach(function (p) {
        var resposta = mapa(p.respostas)[q.ordem];
        var nota = mapa(p.notas)[q.ordem];
        var caixa = el('div', 'pa-resposta');
        caixa.dataset.id = p.id;
        caixa.dataset.ordem = q.ordem;
        caixa.appendChild(el('strong', '', p.nome));
        caixa.appendChild(el('p', 'pa-resposta-texto', resposta && (resposta.texto || '').trim() ? resposta.texto : '(sem resposta)'));
        var linha = el('div', 'pa-resposta-nota');
        var pontos = el('input');
        pontos.type = 'number'; pontos.min = '0'; pontos.max = String(q.pontos); pontos.step = '0.1';
        pontos.value = nota ? nota.pontos : '';
        pontos.setAttribute('aria-label', 'Nota de ' + p.nome);
        var comentario = el('input');
        comentario.type = 'text'; comentario.placeholder = 'Comentário (opcional)';
        comentario.value = nota && nota.comentario ? nota.comentario : '';
        var salvar = el('button', 'pv-botao pa-salvar-nota', 'Gravar nota');
        salvar.type = 'button';
        var estado = el('span', 'pa-aviso', nota ? 'gravada' : '');
        salvar.addEventListener('click', function () {
          var valor = Number(String(pontos.value).replace(',', '.'));
          if (pontos.value === '' || !(valor >= 0 && valor <= Number(q.pontos))) { estado.textContent = 'nota de 0 a ' + virgula(q.pontos); return; }
          estado.textContent = 'gravando';
          dados.nota(chave, p.id, q.ordem, valor, comentario.value.trim()).then(function () {
            p.notas = p.notas.filter(function (n) { return n.ordem !== q.ordem; });
            p.notas.push({ ordem: q.ordem, pontos: valor, comentario: comentario.value.trim() });
            estado.textContent = 'gravada';
          }, function (e) { estado.textContent = e.message; });
        });
        linha.appendChild(pontos); linha.appendChild(comentario); linha.appendChild(salvar); linha.appendChild(estado);
        caixa.appendChild(linha);
        bloco.appendChild(caixa);
      });
      area.appendChild(bloco);
    });
  }

  $('.pa-carregar').addEventListener('click', carregar);

  $('.pa-csv').addEventListener('click', function () {
    if (!correcao) return;
    var questoes = correcao.questoes;
    function campo(v) { return '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"'; }
    var linhas = [['nome', 'situacao', 'bloqueios', 'acertos', 'objetivas'].concat(
      questoes.map(function (q) { return 'q' + q.ordem; }), ['discursivas', 'total', 'discursivas_sem_nota', 'comprovante', 'sha256']).map(campo).join(';')];
    correcao.participantes.filter(function (p) { return p.comecou; }).forEach(function (p) {
      var n = notaDe(p, questoes);
      var resp = mapa(p.respostas), notas = mapa(p.notas);
      linhas.push([p.nome, p.situacao, p.bloqueios, n.acertos, virgula(n.objetiva)].concat(
        questoes.map(function (q) {
          if (q.tipo === 'objetiva') {
            var r = resp[q.ordem];
            return r && r.opcao !== null && r.opcao !== undefined ? LETRAS.charAt(r.opcao) : '';
          }
          return notas[q.ordem] ? virgula(notas[q.ordem].pontos) : '';
        }), [virgula(n.discursiva), virgula(n.total), n.falta, p.codigo || '', p.sha256 || '']).map(campo).join(';'));
    });
    var blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'notas-' + sessao + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  // -------------------------------------------------------------- telas
  //
  // A cada 4 segundos o painel pergunta quem está compartilhando. As imagens só
  // vêm com a aba "Telas" aberta ou com um aluno em observação, e só as que
  // mudaram desde a última consulta. Clicar em um aluno abre a observação: a
  // imagem dele passa a chegar maior, a cada 3 segundos, e o painel tenta o
  // vídeo ao vivo por WebRTC, direto do navegador do aluno.

  var telas = {};        // id -> { enviada_em, sem_tela, imagem }
  var telasDesde = null;
  var vivo = null;       // { id, pedido, pc, respondeu, inicio }
  var NUNCA = '9999-12-31T00:00:00Z';
  // Página em cache de antes da ADR-022 não tem a aba nem o módulo: o painel segue sem as telas.
  var temTelas = Boolean($('.pa-telas') && $('.pa-vivo') && window.IntelIProvaTela);

  function compartilha(p) {
    if (!temTelas) return true;
    var t = telas[p.id];
    return Boolean(t) && t.sem_tela <= SEM_TELA;
  }

  function abaTelasAberta() { return !raiz.querySelector('.pa-aba[data-aba="telas"]').hidden; }

  function consultarTelas() {
    if (!chave || !painel || !temTelas) return Promise.resolve();
    var comImagem = abaTelasAberta() || vivo;
    return dados.telas(chave, sessao, comImagem ? telasDesde : NUNCA).then(function (lista) {
      var novas = {};
      lista.forEach(function (t) {
        var antes = telas[t.id] || {};
        novas[t.id] = { enviada_em: t.enviada_em, sem_tela: t.sem_tela, imagem: t.imagem || antes.imagem || null };
        if (t.imagem && (!telasDesde || t.enviada_em > telasDesde)) telasDesde = t.enviada_em;
      });
      telas = novas;
      desenharTelas();
    }, function () { /* a próxima consulta tenta de novo */ });
  }

  function desenharTelas() {
    if (!painel || !temTelas) return;
    var lista = painel.participantes.filter(function (p) { return p.situacao !== 'entregue'; });
    var com = lista.filter(compartilha).length;
    $('.pa-telas-resumo').textContent = painel.sessao.estado === 'encerrada'
      ? 'Prova encerrada: as imagens das telas foram apagadas do banco.'
      : com + ' de ' + lista.length + ' compartilhando a tela. Clique em um aluno para observar a tela dele.';
    var ul = $('.pa-telas');
    var existentes = {};
    Array.prototype.forEach.call(ul.children, function (li) { existentes[li.dataset.id] = li; });
    lista.forEach(function (p) {
      var li = existentes[p.id];
      if (!li) {
        li = el('li');
        li.dataset.id = p.id;
        var b = el('button', 'pa-tela');
        b.type = 'button';
        b.appendChild(el('img'));
        b.appendChild(el('strong', 'pa-tela-nome'));
        b.appendChild(el('span', 'pa-tela-estado'));
        b.addEventListener('click', function () { abrirVivo(li.dataset.id); });
        li.appendChild(b);
        ul.appendChild(li);
      }
      delete existentes[p.id];
      var t = telas[p.id];
      var ok = compartilha(p);
      li.dataset.tela = ok ? 'sim' : 'nao';
      li.dataset.situacao = p.situacao;
      var img = li.querySelector('img');
      img.alt = 'Tela de ' + p.nome;
      if (t && t.imagem && img.dataset.em !== t.enviada_em) { img.src = t.imagem; img.dataset.em = t.enviada_em; }
      img.hidden = !(t && t.imagem);
      li.querySelector('.pa-tela-nome').textContent = p.nome;
      li.querySelector('.pa-tela-estado').textContent = (p.situacao === 'bloqueado' ? 'bloqueado · ' : '') +
        (ok ? (t.enviada_em ? 'imagem das ' + hora(t.enviada_em) : 'aguardando a primeira imagem') : 'sem tela compartilhada');
      li.querySelector('button').disabled = !ok;
    });
    Object.keys(existentes).forEach(function (id) { existentes[id].remove(); });
    if (vivo) {
      var atual = telas[vivo.id];
      if (atual && atual.imagem) $('.pa-vivo-foto').src = atual.imagem;
    }
  }

  function estadoVivo(texto) { $('.pa-vivo-estado').textContent = texto; }

  function fecharVivo() {
    if (vivo && vivo.pc) { try { vivo.pc.close(); } catch (e) { /* já fechada */ } }
    vivo = null;
    var video = $('.pa-vivo-video');
    video.srcObject = null;
    video.hidden = true;
    $('.pa-vivo-foto').hidden = false;
    $('.pa-vivo').hidden = true;
  }

  function abrirVivo(id) {
    fecharVivo();
    var p = painel.participantes.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    var meu = vivo = { id: id, pedido: null, pc: null, respondeu: false, inicio: Date.now() };
    $('.pa-vivo-nome').textContent = p.nome;
    $('.pa-vivo-foto').src = (telas[id] && telas[id].imagem) || '';
    $('.pa-vivo').hidden = false;
    estadoVivo('Imagem a cada 3 segundos. Pedindo o vídeo ao vivo.');
    dados.telaPedir(chave, id).then(function (n) {
      if (vivo !== meu) return;
      meu.pedido = n;
      sondarVivo(meu);
    }, function (e) { if (vivo === meu) estadoVivo(e.message); });
  }

  // Enquanto a observação está aberta, esta consulta mantém as imagens maiores
  // do aluno e traz a oferta de vídeo quando ela chega.
  function sondarVivo(meu) {
    if (vivo !== meu) return;
    dados.telaAdminSinal(chave, meu.id, meu.pedido, null).then(function (r) {
      if (vivo !== meu) return;
      if (!meu.respondeu && r.oferta && r.pedido === meu.pedido) responderVivo(meu, r.oferta);
      else if (!meu.respondeu && Date.now() - meu.inicio > 30000) {
        estadoVivo('Imagem a cada 3 segundos. O navegador do aluno não ofereceu o vídeo ao vivo.');
      }
      setTimeout(function () { sondarVivo(meu); }, meu.respondeu ? 5000 : 1000);
    }, function () { setTimeout(function () { sondarVivo(meu); }, 3000); });
  }

  function responderVivo(meu, oferta) {
    meu.respondeu = true;
    if (!window.RTCPeerConnection) { estadoVivo('Imagem a cada 3 segundos. Este navegador não recebe vídeo ao vivo.'); return; }
    var pc = meu.pc = new RTCPeerConnection({ iceServers: window.IntelIProvaTela.servidores(dados.tipo === 'memoria') });
    var video = $('.pa-vivo-video');
    pc.addEventListener('track', function (e) {
      if (vivo !== meu) return;
      video.srcObject = e.streams[0] || new MediaStream([e.track]);
      video.play().catch(function () {});
    });
    pc.addEventListener('connectionstatechange', function () {
      if (vivo !== meu) return;
      raiz.dataset.vivo = pc.connectionState;
      if (pc.connectionState === 'connected') {
        video.hidden = false;
        $('.pa-vivo-foto').hidden = true;
        estadoVivo('Vídeo ao vivo.');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        video.hidden = true;
        $('.pa-vivo-foto').hidden = false;
        estadoVivo('Imagem a cada 3 segundos. A rede não permitiu a conexão direta para o vídeo ao vivo.');
      }
    });
    pc.setRemoteDescription({ type: 'offer', sdp: oferta })
      .then(function () { return pc.createAnswer(); })
      .then(function (resposta) { return pc.setLocalDescription(resposta); })
      .then(function () { return window.IntelIProvaTela.esperarGelo(pc); })
      .then(function () {
        if (vivo !== meu) return;
        estadoVivo('Imagem a cada 3 segundos. Conectando o vídeo ao vivo.');
        return dados.telaAdminSinal(chave, meu.id, meu.pedido, pc.localDescription.sdp);
      })
      .catch(function () { if (vivo === meu) estadoVivo('Imagem a cada 3 segundos. O vídeo ao vivo não conectou.'); });
  }

  if (temTelas) $('.pa-vivo-fechar').addEventListener('click', fecharVivo);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && vivo) fecharVivo(); });

  // ------------------------------------------------------------ partida

  if (chave) consultar();
  setInterval(function () { if (chave) consultar(); }, 2000);
  setInterval(function () { consultarTelas(); }, 4000);
  setInterval(function () { if (vivo) consultarTelas(); }, 1500);
})();
