// Desenho do conteúdo de uma questão da prova, usado pela tela do aluno e pela
// do professor. O conteúdo vem do banco como dado e entra no DOM só por
// textContent, nunca como HTML.
//
//   conteudo = { titulo, blocos: [bloco], enunciado, alternativas: [texto] }
//   bloco    = { tipo: 'p', texto } | { tipo: 'codigo', texto }
//            | { tipo: 'tabela', cabecalho: [texto], linhas: [[texto]] }
//
// Em texto corrido, `crases` viram código e **asteriscos** viram destaque.
(function () {
  'use strict';

  function linha(alvo, texto) {
    String(texto || '').split(/(`[^`]+`|\*\*[^*]+\*\*)/).forEach(function (parte) {
      if (!parte) return;
      var no;
      if (parte.charAt(0) === '`') { no = document.createElement('code'); no.textContent = parte.slice(1, -1); }
      else if (parte.slice(0, 2) === '**') { no = document.createElement('strong'); no.textContent = parte.slice(2, -2); }
      else no = document.createTextNode(parte);
      alvo.appendChild(no);
    });
    return alvo;
  }

  function bloco(b) {
    if (b.tipo === 'codigo') {
      var pre = document.createElement('pre');
      pre.className = 'pv-codigo';
      var linhas = String(b.texto || '').split('\n');
      linhas.forEach(function (texto, i) {
        var l = document.createElement('span');
        l.className = 'pv-codigo-linha';
        var n = document.createElement('span');
        n.className = 'pv-codigo-n';
        n.textContent = String(i + 1);
        var c = document.createElement('code');
        c.textContent = texto || ' ';
        l.appendChild(n); l.appendChild(c);
        pre.appendChild(l);
      });
      return pre;
    }
    if (b.tipo === 'tabela') {
      var t = document.createElement('table');
      t.className = 'pv-tabela';
      if (b.cabecalho) {
        var tr = t.createTHead().insertRow();
        b.cabecalho.forEach(function (c) { var th = document.createElement('th'); linha(th, c); tr.appendChild(th); });
      }
      var corpo = t.createTBody();
      (b.linhas || []).forEach(function (l) {
        var r = corpo.insertRow();
        l.forEach(function (c) { linha(r.insertCell(), c); });
      });
      return t;
    }
    return linha(document.createElement('p'), b.texto);
  }

  function blocos(alvo, lista) {
    alvo.textContent = '';
    (lista || []).forEach(function (b) { alvo.appendChild(bloco(b)); });
  }

  // Embaralhamento reprodutível, com o nome do aluno como chave: o mesmo nome,
  // na mesma sessão, vê sempre a mesma ordem, em qualquer navegador, e o
  // professor refaz a ordem de um aluno só com o nome dele. Maiúsculas, acentos
  // e espaços repetidos não mudam a chave.
  function chaveDoAluno(nome, sessao) {
    var limpo = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
    return limpo + '|' + (sessao || '');
  }

  function semente(texto) {
    var h = 1779033703 ^ texto.length;
    for (var i = 0; i < texto.length; i++) {
      h = Math.imul(h ^ texto.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
  }

  function embaralhar(lista, chave) {
    var sorteio = semente(chave);
    var copia = lista.slice();
    for (var i = copia.length - 1; i > 0; i--) {
      var j = Math.floor(sorteio() * (i + 1));
      var t = copia[i]; copia[i] = copia[j]; copia[j] = t;
    }
    return copia;
  }

  window.IntelIProvaConteudo = { linha: linha, blocos: blocos, embaralhar: embaralhar, chaveDoAluno: chaveDoAluno };
})();
