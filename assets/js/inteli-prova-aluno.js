// Tela do aluno da prova em tela cheia (prova/index.html, ADR-020).
//
// Estados de <main data-estado>:
//   sem-sessao, sem-suporte, entrar, esperar, portao, prova, bloqueado, entregue
//
// Tela compartilhada (ADR-022): ao entrar, o aluno autoriza a captura da tela
// inteira, e o professor vê miniaturas e o vídeo ao vivo. Quem não consegue
// compartilhar faz a prova assim mesmo e aparece no painel como "sem tela".
// Parar o compartilhamento com a prova aberta bloqueia, como as outras saídas.
//
// Vigilância, ligada só no estado "prova": sair da tela cheia, a janela perder
// o foco ou a aba ficar oculta bloqueia a tela na hora e registra a ocorrência
// no banco. O bloqueio só sai quando o professor libera, e a volta exige um
// clique, porque o navegador só entra em tela cheia a partir de um gesto.
// Recarregar a página com a prova começada também bloqueia.
//
// No modo de ensaio (?prova-demo=1), ?prova-tela=simulada troca a tela cheia e
// o foco do navegador por um par de variáveis, que os testes mudam por
// window.IntelIProvaTeste. Fora do modo de ensaio o parâmetro não tem efeito.
(function () {
  'use strict';

  var raiz = document.querySelector('.pv');
  if (!raiz) return;

  var params = new URLSearchParams(window.location.search);
  var sessao = params.get('s');
  var conteudo = window.IntelIProvaConteudo;
  var BATIDA = 3000;
  var LETRAS = 'ABCDEFGH';
  var MOTIVOS = {
    'saiu-da-tela-cheia': 'A janela saiu da tela cheia.',
    'perdeu-o-foco': 'A página perdeu o foco: outra janela ou outro programa recebeu o clique ou o teclado.',
    'aba-oculta': 'A aba da prova ficou oculta.',
    'recarregou-a-pagina': 'A página foi recarregada com a prova em andamento.',
    'parou-de-compartilhar': 'O compartilhamento da tela foi interrompido.'
  };

  function $(seletor) { return raiz.querySelector(seletor); }
  function mostrar(estado) { raiz.dataset.estado = estado; }

  if (!sessao) { mostrar('sem-sessao'); return; }

  var dados;
  try { dados = window.IntelIProvaDados.criar(); }
  catch (e) { mostrar('sem-sessao'); $('.pv-sem-sessao p').textContent = e.message; return; }

  // ------------------------------------------------------- tela e foco

  var simulada = dados.tipo === 'memoria' && params.get('prova-tela') === 'simulada';
  var falsa = { cheia: false, foco: true };
  var tela = simulada ? {
    suporte: function () { return true; },
    cheia: function () { return falsa.cheia; },
    foco: function () { return falsa.foco; },
    entrar: function () { falsa.cheia = true; falsa.foco = true; return Promise.resolve(); },
    sair: function () { falsa.cheia = false; return Promise.resolve(); }
  } : {
    suporte: function () { return Boolean(document.fullscreenEnabled); },
    cheia: function () { return Boolean(document.fullscreenElement); },
    foco: function () { return document.hasFocus() && document.visibilityState === 'visible'; },
    entrar: function () { return document.documentElement.requestFullscreen({ navigationUI: 'hide' }); },
    sair: function () { return document.fullscreenElement ? document.exitFullscreen() : Promise.resolve(); }
  };

  if (!tela.suporte()) { mostrar('sem-suporte'); return; }

  // -------------------------------------------------------- identidade

  var CHAVE_EU = 'inteli-prova-eu:' + sessao;
  var CHAVE_LOCAL = 'inteli-prova-local:' + sessao;
  function lerJson(chave, padrao) {
    try { return JSON.parse(localStorage.getItem(chave)) || padrao; } catch (e) { return padrao; }
  }
  function gravarJson(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* aba privada */ }
  }

  var eu = lerJson(CHAVE_EU, null);
  var local = lerJson(CHAVE_LOCAL, { marcadas: [], pendentes: {}, atual: 0 });

  // ------------------------------------------------------------ estado

  var ultimo = null;          // última resposta de dados.estado
  var desvio = 0;             // relógio do servidor menos o relógio local
  var questoes = null;        // na ordem em que este participante vê
  var respostas = {};         // ordem -> { opcao, texto }
  var bloqueio = null;        // null | 'enviando' | 'confirmado'
  var podeFicarFora = false;  // verdadeiro logo depois da liberação do professor
  var exigeClique = false;    // a volta depois da liberação exige um clique
  var novaCarga = true;       // primeira batida depois de carregar a página
  var carregando = false;
  var entregando = false;
  var enviadas = {};

  function estadoAtual() { return raiz.dataset.estado; }

  // --------------------------------------------------------- vigilância

  function infracao(tipo) {
    if (estadoAtual() !== 'prova' && tipo !== 'recarregou-a-pagina') {
      if (estadoAtual() === 'bloqueado' && !enviadas[tipo]) registrar(tipo);
      return;
    }
    bloqueio = 'enviando';
    enviadas = {};
    $('.pv-bloqueado-motivo').textContent = MOTIVOS[tipo] || '';
    fecharConfirmacao();
    mostrar('bloqueado');
    registrar(tipo);
  }

  function registrar(tipo) {
    enviadas[tipo] = true;
    dados.ocorrencia(eu.id, tipo).then(function () {
      if (bloqueio === 'enviando') bloqueio = 'confirmado';
    }, function () {
      setTimeout(function () { if (bloqueio === 'enviando') registrar(tipo); }, 2000);
    });
  }

  if (!simulada) {
    document.addEventListener('fullscreenchange', function () {
      if (!tela.cheia()) infracao('saiu-da-tela-cheia');
    });
    window.addEventListener('blur', function () {
      // O navegador dispara blur ao entrar em tela cheia em alguns sistemas:
      // confere de novo depois de um instante antes de bloquear.
      setTimeout(function () { if (!document.hasFocus()) infracao('perdeu-o-foco'); }, 250);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') infracao('aba-oculta');
    });
  } else {
    window.IntelIProvaTeste = {
      sairDaTelaCheia: function () { falsa.cheia = false; infracao('saiu-da-tela-cheia'); },
      perderFoco: function () { falsa.foco = false; infracao('perdeu-o-foco'); },
      ocultarAba: function () { falsa.foco = false; infracao('aba-oculta'); }
    };
  }

  // ------------------------------------------------- tela compartilhada

  // Página em cache de antes da ADR-022 não carrega o módulo da captura: a
  // prova segue sem ela.
  var semCaptura = {
    criar: function () {
      return { suporte: function () { return false; }, ativa: function () { return false; },
               iniciar: function () { return Promise.reject(new Error('')); }, parar: function () {}, interromper: function () {} };
    }
  };
  var captura = (window.IntelIProvaTela || semCaptura).criar({
    dados: dados,
    id: function () { return eu ? eu.id : null; },
    simulada: simulada,
    recusada: dados.tipo === 'memoria' && params.get('prova-captura') === 'recusada',
    aoParar: function () { mostrarCaptura(''); infracao('parou-de-compartilhar'); }
  });

  var erroCaptura = '';
  function mostrarCaptura(erro) {
    if (erro !== undefined) erroCaptura = erro;
    var ativa = captura.ativa();
    Array.prototype.forEach.call(raiz.querySelectorAll('.pv-captura-estado'), function (p) {
      p.textContent = ativa ? 'Sua tela inteira está compartilhada com o professor.'
        : (captura.suporte() ? 'Sua tela não está compartilhada com o professor. ' : 'Este navegador não compartilha a tela. ') + erroCaptura;
      p.dataset.alerta = ativa ? 'nao' : 'sim';
    });
    Array.prototype.forEach.call(raiz.querySelectorAll('.pv-compartilhar'), function (b) {
      b.hidden = ativa || !captura.suporte();
    });
    raiz.dataset.captura = ativa ? 'sim' : 'nao';
  }

  function compartilhar() {
    return captura.iniciar().then(function () { mostrarCaptura(''); }, function (falha) { mostrarCaptura(falha.message); });
  }

  Array.prototype.forEach.call(raiz.querySelectorAll('.pv-compartilhar'), function (b) {
    b.addEventListener('click', compartilhar);
  });
  if (simulada) window.IntelIProvaTeste.pararDeCompartilhar = function () { captura.interromper(); };

  // Copiar, colar, recortar, menu de contexto e impressão ficam desligados.
  ['copy', 'cut', 'paste', 'contextmenu', 'dragstart', 'drop'].forEach(function (evento) {
    document.addEventListener(evento, function (e) { e.preventDefault(); });
  });
  document.addEventListener('keydown', function (e) {
    var tecla = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ['p', 's', 'u'].indexOf(tecla) !== -1) e.preventDefault();
  });

  // ------------------------------------------------------------ batida

  function bater() {
    if (!eu) return Promise.resolve();
    return dados.estado(eu.id, tela.cheia(), tela.foco()).then(function (e) {
      ultimo = e;
      desvio = Date.parse(e.agora) - Date.now();
      decidir(e);
    }, function (erro) {
      if (/não encontrado/.test(erro.message)) { esquecer(); mostrar('entrar'); }
    });
  }

  function esquecer() {
    eu = null;
    try { localStorage.removeItem(CHAVE_EU); localStorage.removeItem(CHAVE_LOCAL); } catch (e) { /* aba privada */ }
    local = { marcadas: [], pendentes: {}, atual: 0 };
  }

  function restante() {
    if (!ultimo || !ultimo.termina_em) return null;
    return Date.parse(ultimo.termina_em) - (Date.now() + desvio);
  }

  function decidir(e) {
    if (entregando) { if (e.situacao === 'entregue') buscarComprovante(); return; }
    var primeira = novaCarga;
    novaCarga = false;
    $('.pv-titulo').textContent = e.titulo;
    $('.pv-quem').textContent = e.nome;
    $('.pv-quem').hidden = false;

    if (e.situacao === 'entregue' || e.sessao === 'encerrada') { bloqueio = null; mostrarEntregue(e); return; }
    mostrarCaptura();
    if (e.sessao === 'espera') {
      $('.pv-espera-tela').textContent = tela.cheia()
        ? 'Você está em tela cheia. A prova abre nesta janela assim que o professor iniciar.'
        : 'Esta janela ainda não está em tela cheia.';
      $('.pv-esperar .pv-entrar-cheia').hidden = tela.cheia();
      mostrar('esperar');
      return;
    }
    // Sessão aberta.
    if (restante() !== null && restante() <= 0) { entregar(true); return; }
    if (e.situacao === 'bloqueado') {
      bloqueio = 'confirmado';
      if (estadoAtual() !== 'bloqueado') { $('.pv-bloqueado-motivo').textContent = ''; mostrar('bloqueado'); }
      return;
    }
    if (bloqueio === 'enviando') return;
    if (bloqueio === 'confirmado') {
      // O professor liberou.
      bloqueio = null;
      podeFicarFora = true;
      exigeClique = true;
    }
    if (primeira && e.comecou && !tela.cheia()) { infracao('recarregou-a-pagina'); return; }
    // Depois da liberação a volta passa sempre pelo clique, que devolve a tela
    // cheia e o foco à página.
    if (tela.cheia() && !exigeClique) { abrirProva(); return; }
    if (estadoAtual() === 'prova') { infracao('saiu-da-tela-cheia'); return; }
    $('.pv-portao-titulo').textContent = podeFicarFora ? 'Prova liberada pelo professor' : 'A prova começou';
    mostrar('portao');
  }

  // Comprovante: o selo é emitido pelo banco na entrega. A tela pede o
  // comprovante até conseguir e libera o botão do PDF.
  var comprovante = null;
  var buscando = false;
  function buscarComprovante() {
    if (comprovante || buscando || !eu) return;
    buscando = true;
    dados.comprovante(eu.id).then(function (c) {
      buscando = false;
      comprovante = c;
      $('.pv-comprovante-codigo').textContent = window.IntelIProvaPdf.codigo(c.codigo);
      $('.pv-comprovante-hash').textContent = c.sha256;
      $('.pv-comprovante').hidden = false;
    }, function () { buscando = false; });
  }
  $('.pv-baixar').addEventListener('click', function () {
    if (!comprovante) return;
    var endereco = new URL('verificar.html', window.location.href);
    endereco.search = '?c=' + comprovante.codigo;
    window.IntelIProvaPdf.baixar(comprovante, conteudo.chaveDoAluno(comprovante.nome, sessao), endereco.href);
  });

  function mostrarEntregue(e) {
    captura.parar();
    if (e.situacao === 'entregue') buscarComprovante();
    if (estadoAtual() === 'entregue') return;
    $('.pv-entregue-texto').textContent = e.situacao === 'entregue'
      ? 'Suas respostas estão gravadas. Pode fechar esta janela.'
      : 'A prova foi encerrada pelo professor.';
    mostrar('entregue');
    tela.sair().catch(function () {});
  }

  // ------------------------------------------------------------- prova

  function abrirProva() {
    if (estadoAtual() === 'prova' || carregando) return;
    if (questoes) { podeFicarFora = false; mostrar('prova'); desenhar(); return; }
    carregando = true;
    dados.questoes(eu.id).then(function (r) {
      carregando = false;
      var objetivas = r.questoes.filter(function (q) { return q.tipo === 'objetiva'; });
      var discursivas = r.questoes.filter(function (q) { return q.tipo !== 'objetiva'; });
      // A chave do embaralhamento é o nome gravado no banco, com a sessão.
      var chave = conteudo.chaveDoAluno(ultimo.nome, sessao);
      questoes = conteudo.embaralhar(objetivas, chave + ':ordem').concat(discursivas);
      questoes.forEach(function (q) {
        if (q.tipo !== 'objetiva') return;
        var indices = q.conteudo.alternativas.map(function (_, i) { return i; });
        q.alternativas = conteudo.embaralhar(indices, chave + ':alt:' + q.ordem);
      });
      r.respostas.forEach(function (x) { respostas[x.ordem] = { opcao: x.opcao, texto: x.texto }; });
      // Resposta digitada e ainda não confirmada pelo banco vale mais que a do banco.
      Object.keys(local.pendentes).forEach(function (k) { respostas[k] = local.pendentes[k]; });
      if (local.atual >= questoes.length) local.atual = 0;
      podeFicarFora = false;
      if (!tela.cheia()) { infracao('saiu-da-tela-cheia'); return; }
      mostrar('prova');
      desenhar();
      descarregar();
    }, function (erro) {
      carregando = false;
      $('.pv-portao .pv-erro').textContent = 'Não foi possível abrir as questões: ' + erro.message;
    });
  }

  function respondida(q) {
    var r = respostas[q.ordem];
    if (!r) return false;
    return q.tipo === 'objetiva' ? (r.opcao !== null && r.opcao !== undefined) : (r.texto || '').trim().length > 0;
  }

  function desenharMapa() {
    var mapa = $('.pv-mapa');
    mapa.textContent = '';
    questoes.forEach(function (q, i) {
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pv-mapa-item';
      b.textContent = String(i + 1);
      if (respondida(q)) b.dataset.respondida = 'sim';
      if (local.marcadas.indexOf(q.ordem) !== -1) b.dataset.marcada = 'sim';
      if (i === local.atual) b.setAttribute('aria-current', 'true');
      b.setAttribute('aria-label', 'Questão ' + (i + 1) + (respondida(q) ? ', respondida' : ', sem resposta'));
      b.addEventListener('click', function () { ir(i); });
      li.appendChild(b);
      mapa.appendChild(li);
    });
  }

  function desenhar() {
    var q = questoes[local.atual];
    var pontos = String(q.pontos).replace('.', ',');
    $('.pv-questao-rotulo').textContent = 'Questão ' + (local.atual + 1) + ' de ' + questoes.length +
      ' · ' + (q.tipo === 'objetiva' ? 'objetiva' : 'discursiva') + ' · vale ' + pontos;
    $('.pv-questao-titulo').textContent = q.conteudo.titulo || '';
    conteudo.blocos($('.pv-questao-corpo'), q.conteudo.blocos);
    var enunciado = $('.pv-questao-enunciado');
    enunciado.textContent = '';
    conteudo.linha(enunciado, q.conteudo.enunciado);

    var alternativas = $('.pv-alternativas');
    var discursiva = $('.pv-discursiva');
    alternativas.textContent = '';
    alternativas.hidden = q.tipo !== 'objetiva';
    discursiva.hidden = q.tipo === 'objetiva';
    var r = respostas[q.ordem] || {};

    if (q.tipo === 'objetiva') {
      q.alternativas.forEach(function (original, posicao) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'pv-alternativa';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', r.opcao === original ? 'true' : 'false');
        var letra = document.createElement('span');
        letra.className = 'pv-alternativa-letra';
        letra.textContent = LETRAS.charAt(posicao);
        var texto = document.createElement('span');
        texto.className = 'pv-alternativa-texto';
        conteudo.linha(texto, q.conteudo.alternativas[original]);
        b.appendChild(letra); b.appendChild(texto);
        b.addEventListener('click', function () {
          var atual = respostas[q.ordem] || {};
          // Clicar de novo na alternativa marcada desfaz a marcação.
          guardar(q.ordem, { opcao: atual.opcao === original ? null : original, texto: null });
          desenhar();
        });
        alternativas.appendChild(b);
      });
    } else {
      var campo = $('.pv-texto');
      campo.value = r.texto || '';
      contar();
    }

    $('.pv-marcar').textContent = local.marcadas.indexOf(q.ordem) !== -1 ? 'Desmarcar a revisão' : 'Marcar para revisão';
    $('.pv-anterior').disabled = local.atual === 0;
    $('.pv-proxima').disabled = local.atual === questoes.length - 1;
    desenharMapa();
    gravarJson(CHAVE_LOCAL, local);
  }

  function contar() {
    $('.pv-contagem').textContent = $('.pv-texto').value.length + ' de 6000 caracteres';
  }

  function ir(i) {
    if (i < 0 || i >= questoes.length) return;
    local.atual = i;
    desenhar();
    $('.pv-questao').scrollTop = 0;
  }

  // ---------------------------------------------------------- gravação

  var enviando = false;
  var atrasoTexto = null;

  function guardar(ordem, valor) {
    respostas[ordem] = valor;
    local.pendentes[ordem] = valor;
    gravarJson(CHAVE_LOCAL, local);
    descarregar();
  }

  function aviso(texto, alerta) {
    var el = $('.pv-salvo');
    el.textContent = texto;
    el.dataset.alerta = alerta ? 'sim' : 'nao';
  }

  function descarregar() {
    if (enviando || !eu) return Promise.resolve();
    var ordens = Object.keys(local.pendentes);
    if (!ordens.length) return Promise.resolve();
    var ordem = ordens[0];
    var valor = local.pendentes[ordem];
    enviando = true;
    aviso('Gravando');
    return dados.responder(eu.id, Number(ordem), valor.opcao, valor.texto).then(function () {
      enviando = false;
      if (local.pendentes[ordem] === valor) delete local.pendentes[ordem];
      gravarJson(CHAVE_LOCAL, local);
      var hora = new Date().toLocaleTimeString('pt-BR');
      if (Object.keys(local.pendentes).length) return descarregar();
      aviso('Respostas gravadas às ' + hora);
    }, function (erro) {
      enviando = false;
      if (/fechada|bloqueado|entregue/.test(erro.message)) { aviso('Resposta não gravada: ' + erro.message, true); return; }
      aviso('Sem conexão. Tentando gravar de novo', true);
      setTimeout(descarregar, 3000);
    });
  }

  $('.pv-texto').addEventListener('input', function () {
    var q = questoes[local.atual];
    var valor = { opcao: null, texto: this.value };
    respostas[q.ordem] = valor;
    local.pendentes[q.ordem] = valor;
    contar();
    clearTimeout(atrasoTexto);
    atrasoTexto = setTimeout(function () { gravarJson(CHAVE_LOCAL, local); descarregar(); desenharMapa(); }, 1200);
  });

  // ----------------------------------------------------------- entrega

  function fecharConfirmacao() { $('.pv-confirma').hidden = true; }

  function entregar(porTempo) {
    if (entregando) return;
    entregando = true;
    clearTimeout(atrasoTexto);
    gravarJson(CHAVE_LOCAL, local);
    fecharConfirmacao();
    mostrar('entregue');
    captura.parar();
    $('.pv-entregue-texto').textContent = porTempo ? 'O tempo acabou. Gravando as respostas.' : 'Gravando as respostas.';
    var tentar = function () {
      Promise.resolve(descarregar()).then(function () {
        if (Object.keys(local.pendentes).length && !porTempo) throw new Error('pendente');
        return dados.entregar(eu.id);
      }).then(function () {
        $('.pv-entregue-texto').textContent = (porTempo ? 'O tempo acabou. ' : '') +
          'Suas respostas estão gravadas. Pode fechar esta janela.';
        buscarComprovante();
        tela.sair().catch(function () {});
      }, function () { setTimeout(tentar, 2500); });
    };
    tentar();
  }

  $('.pv-entregar').addEventListener('click', function () {
    var faltam = questoes.filter(function (q) { return !respondida(q); }).length;
    $('.pv-confirma-texto').textContent = (faltam
      ? (faltam === 1 ? 'Falta responder 1 questão. ' : 'Faltam responder ' + faltam + ' questões. ')
      : 'Todas as questões têm resposta. ') + 'Depois de entregar não é possível voltar.';
    $('.pv-confirma').hidden = false;
  });
  $('.pv-confirma-nao').addEventListener('click', fecharConfirmacao);
  $('.pv-confirma-sim').addEventListener('click', function () { entregar(false); });

  $('.pv-anterior').addEventListener('click', function () { ir(local.atual - 1); });
  $('.pv-proxima').addEventListener('click', function () { ir(local.atual + 1); });
  $('.pv-marcar').addEventListener('click', function () {
    var ordem = questoes[local.atual].ordem;
    var i = local.marcadas.indexOf(ordem);
    if (i === -1) local.marcadas.push(ordem); else local.marcadas.splice(i, 1);
    desenhar();
  });

  // ----------------------------------------------------- entrar e tela

  function pedirTelaCheia() {
    return Promise.resolve().then(function () { return tela.entrar(); }).then(function () {
      exigeClique = false;
      return bater();
    }, function () {
      $('.pv-portao .pv-erro').textContent = 'O navegador recusou a tela cheia. Clique de novo no botão.';
    });
  }

  Array.prototype.forEach.call(raiz.querySelectorAll('.pv-entrar-cheia'), function (b) {
    b.addEventListener('click', pedirTelaCheia);
  });

  $('.pv-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var nome = $('#pv-nome').value.trim();
    var erro = $('.pv-entrar .pv-erro');
    if (nome.split(/\s+/).length < 2) { erro.textContent = 'Informe nome e sobrenome.'; return; }
    erro.textContent = '';
    // O pedido de compartilhamento sai dentro do gesto do clique. O seletor do
    // navegador tira a página da tela cheia, então a tela cheia vem depois: se o
    // navegador a recusar por falta de gesto, a tela de espera mostra o botão.
    var pronta = captura.suporte() ? compartilhar() : Promise.resolve();
    pronta.then(function () {
      var cheia = Promise.resolve().then(function () { return tela.entrar(); }).catch(function () {});
      return dados.entrar(sessao, nome).then(function (id) {
        eu = { id: id, nome: nome };
        gravarJson(CHAVE_EU, eu);
        novaCarga = false;
        return cheia.then(bater);
      }, function (falha) { erro.textContent = 'Não foi possível entrar: ' + falha.message; });
    });
  });

  // ------------------------------------------------------------ relógio

  function formatar(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), seg = s % 60;
    function dois(n) { return (n < 10 ? '0' : '') + n; }
    return (h ? h + ':' + dois(m) : String(m)) + ':' + dois(seg);
  }

  setInterval(function () {
    var r = restante();
    var relogio = $('.pv-relogio');
    var aberta = ultimo && ultimo.sessao === 'aberta' && estadoAtual() !== 'entregue';
    relogio.hidden = !aberta || r === null;
    if (!aberta || r === null) return;
    $('.pv-relogio-valor').textContent = formatar(r);
    relogio.dataset.alerta = r <= 5 * 60000 ? 'sim' : 'nao';
    if (r <= 0 && eu && !entregando) entregar(true);
  }, 500);

  // ------------------------------------------------------------ partida

  if (eu) bater(); else mostrar('entrar');
  setInterval(bater, BATIDA);
})();
