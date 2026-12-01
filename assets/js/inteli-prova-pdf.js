// Comprovante de respostas da prova em PDF, gerado no navegador (ADR-021).
//
// O PDF é escrito aqui, sem biblioteca: páginas A4, fonte Courier da própria
// especificação do PDF (largura fixa, o que torna a quebra de linha uma conta
// de caracteres) e texto em WinAnsi, que cobre a acentuação do português.
// Caractere fora dessa tabela sai como "?": o SHA-256 das discursivas é
// calculado pelo servidor sobre o texto original, e não sobre o que o PDF mostra.
//
// O comprovante traz as respostas do próprio aluno e o selo do servidor. Ele
// não reproduz enunciado, código nem alternativa.
//
//   IntelIProvaPdf.montar(comprovante, chaveDoAluno, endereco)     -> [linha]
//   IntelIProvaPdf.gerar(linhas, rodape)                           -> Uint8Array
//   IntelIProvaPdf.baixar(comprovante, chaveDoAluno, endereco)
// chaveDoAluno é IntelIProvaConteudo.chaveDoAluno(nome, sessao), a mesma da tela.
//   IntelIProvaPdf.codigo(texto)                                   -> "XXXX-XXXX-..."
(function () {
  'use strict';

  var LARGURA = 595, ALTURA = 842, MARGEM = 50;
  var CORPO = 9, COLUNAS = 88;
  var LETRAS = 'ABCDEFGH';
  var ESPECIAIS = { 0x20AC: 0x80, 0x2026: 0x85, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94,
                    0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97 };

  function codigo(texto) {
    return String(texto || '').replace(/(.{4})(?=.)/g, '$1-');
  }

  // Texto como literal de PDF em WinAnsi, só com caracteres ASCII no arquivo.
  function literal(texto) {
    var saida = '';
    for (var i = 0; i < texto.length; i++) {
      var c = texto.charCodeAt(i);
      if (ESPECIAIS[c]) c = ESPECIAIS[c];
      else if (c > 0xFF || (c >= 0x7F && c < 0xA0) || c < 0x20) c = 0x3F;
      if (c === 0x28 || c === 0x29 || c === 0x5C) saida += '\\' + String.fromCharCode(c);
      else if (c < 0x7F) saida += String.fromCharCode(c);
      else saida += '\\' + ('000' + c.toString(8)).slice(-3);
    }
    return '(' + saida + ')';
  }

  function quebrar(texto, colunas) {
    var linhas = [];
    String(texto).replace(/\t/g, '    ').split(/\r?\n/).forEach(function (paragrafo) {
      var atual = '';
      paragrafo.split(' ').forEach(function (palavra) {
        while (palavra.length > colunas) {
          if (atual) { linhas.push(atual); atual = ''; }
          linhas.push(palavra.slice(0, colunas));
          palavra = palavra.slice(colunas);
        }
        if (!atual) atual = palavra;
        else if ((atual + ' ' + palavra).length <= colunas) atual += ' ' + palavra;
        else { linhas.push(atual); atual = palavra; }
      });
      linhas.push(atual);
    });
    return linhas;
  }

  function coluna(texto, largura) {
    texto = String(texto);
    if (texto.length > largura) return texto.slice(0, largura - 1) + '.';
    return texto + new Array(largura - texto.length + 1).join(' ');
  }

  function montar(c, id, endereco) {
    var conteudo = window.IntelIProvaConteudo;
    var linhas = [];
    function titulo(t) { linhas.push({ t: '' }); linhas.push({ t: t, b: true, s: 11 }); }
    function texto(t, negrito) { quebrar(t, COLUNAS).forEach(function (l) { linhas.push({ t: l, b: negrito }); }); }

    var entregue = new Date(c.entregue_em);
    linhas.push({ t: 'COMPROVANTE DE RESPOSTAS', b: true, s: 15 });
    texto(c.titulo, true);
    texto('Inteli - Instituto de Tecnologia e Liderança · Módulo 08 AdmTech');
    linhas.push({ t: '' });
    texto('Aluno:        ' + c.nome);
    texto('Entregue em:  ' + entregue.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
          ' (horário de Brasília)');
    texto('              ' + entregue.toISOString().slice(0, 19) + 'Z (UTC, valor assinado)');
    texto('Bloqueios:    ' + c.bloqueios);
    texto('Código:       ' + codigo(c.codigo));

    // A mesma ordem que o aluno viu na tela (assets/js/inteli-prova-aluno.js).
    var objetivas = conteudo.embaralhar(c.itens.filter(function (q) { return q.tipo === 'objetiva'; }), id + ':ordem');
    var discursivas = c.itens.filter(function (q) { return q.tipo !== 'objetiva'; });

    titulo('RESPOSTAS OBJETIVAS');
    texto('A ordem das questões e das alternativas foi embaralhada na sua tela. A letra de registro é ' +
          'a posição da alternativa na ordem original da prova, usada na correção e no SHA-256.');
    linhas.push({ t: '' });
    linhas.push({ t: coluna('Na tela', 9) + coluna('Código', 9) + coluna('Questão', 38) + coluna('Letra na tela', 15) + 'Letra de registro', b: true });
    objetivas.forEach(function (q, i) {
      var marcou = q.opcao !== null && q.opcao !== undefined;
      var indices = [];
      for (var k = 0; k < q.alternativas; k++) indices.push(k);
      var naTela = marcou ? LETRAS.charAt(conteudo.embaralhar(indices, id + ':alt:' + q.ordem).indexOf(q.opcao)) : '-';
      linhas.push({ t: coluna(String(i + 1), 9) + coluna('Q' + q.ordem, 9) + coluna(q.titulo || '', 38) +
                       coluna(naTela, 15) + (marcou ? LETRAS.charAt(q.opcao) : '-') });
    });

    if (discursivas.length) titulo('RESPOSTAS DISCURSIVAS');
    discursivas.forEach(function (q, i) {
      linhas.push({ t: '' });
      texto((objetivas.length + i + 1) + ' na tela · Q' + q.ordem + ' · ' + (q.titulo || ''), true);
      var sha = (c.respostas.split(';').filter(function (parte) { return parte.indexOf(q.ordem + ':') === 0; })[0] || '').split(':')[1];
      texto('SHA-256 do texto: ' + (sha && sha !== '-' ? sha : 'sem resposta'));
      if ((q.texto || '').trim()) { linhas.push({ t: '' }); texto(q.texto); }
    });

    titulo('REGISTRO');
    texto('Linha de respostas, na ordem original da prova (letra de registro das objetivas e SHA-256 do texto das discursivas):');
    quebrar(c.respostas, COLUNAS).forEach(function (l) { linhas.push({ t: l }); });
    linhas.push({ t: '' });
    texto('SHA-256 da linha de respostas:', true);
    linhas.push({ t: c.sha256 });
    texto('Assinatura do servidor (HMAC-SHA-256):', true);
    linhas.push({ t: c.assinatura });
    texto('Verificação:', true);
    linhas.push({ t: endereco });

    titulo('COMO CONFERIR');
    texto('1. O SHA-256 acima é o da linha de respostas, em UTF-8, sem quebra de linha. Qualquer pessoa refaz essa conta.');
    texto('2. A assinatura é calculada pelo servidor com um segredo que só ele tem, sobre a sessão, o nome, o horário da entrega em UTC e o SHA-256.');
    texto('3. No endereço de verificação, o servidor refaz as contas sobre as respostas gravadas e informa se elas ainda conferem com este comprovante.');
    texto('4. Caractere fora do alfabeto latino aparece como "?" neste arquivo. O SHA-256 de cada texto foi calculado sobre o texto original.');
    return linhas;
  }

  function gerar(linhas, rodape) {
    // Paginação.
    var paginas = [[]];
    var y = ALTURA - MARGEM;
    linhas.forEach(function (l) {
      var corpo = l.s || CORPO;
      var passo = Math.round(corpo * 1.38);
      if (y - passo < MARGEM + 24) { paginas.push([]); y = ALTURA - MARGEM; }
      y -= passo;
      paginas[paginas.length - 1].push({ t: l.t, b: l.b, s: corpo, y: y });
    });

    var objetos = [];
    function objeto(corpo) { objetos.push(corpo); return objetos.length; }
    objeto('');  // 1: catálogo, preenchido depois
    objeto('');  // 2: árvore de páginas
    objeto('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
    objeto('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>');
    var filhos = [];
    paginas.forEach(function (pagina, i) {
      var fluxo = 'BT\n';
      pagina.forEach(function (l) {
        if (!l.t) return;
        fluxo += '/' + (l.b ? 'F2' : 'F1') + ' ' + l.s + ' Tf 1 0 0 1 ' + MARGEM + ' ' + l.y + ' Tm ' + literal(l.t) + ' Tj\n';
      });
      fluxo += '/F1 8 Tf 1 0 0 1 ' + MARGEM + ' ' + (MARGEM - 6) + ' Tm ' +
               literal((rodape || '') + ' · página ' + (i + 1) + ' de ' + paginas.length) + ' Tj\nET\n';
      var conteudo = objeto('<< /Length ' + fluxo.length + ' >>\nstream\n' + fluxo + 'endstream');
      filhos.push(objeto('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + LARGURA + ' ' + ALTURA + '] ' +
                         '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + conteudo + ' 0 R >>'));
    });
    objetos[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objetos[1] = '<< /Type /Pages /Kids [' + filhos.map(function (n) { return n + ' 0 R'; }).join(' ') + '] /Count ' + filhos.length + ' >>';

    var pdf = '%PDF-1.4\n';
    var posicoes = [];
    objetos.forEach(function (corpo, i) {
      posicoes.push(pdf.length);
      pdf += (i + 1) + ' 0 obj\n' + corpo + '\nendobj\n';
    });
    var xref = pdf.length;
    pdf += 'xref\n0 ' + (objetos.length + 1) + '\n0000000000 65535 f \n';
    posicoes.forEach(function (p) { pdf += ('0000000000' + p).slice(-10) + ' 00000 n \n'; });
    pdf += 'trailer\n<< /Size ' + (objetos.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';

    // O arquivo inteiro é ASCII: um byte por caractere.
    var bytes = new Uint8Array(pdf.length);
    for (var i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i);
    return bytes;
  }

  function baixar(c, id, endereco) {
    var bytes = gerar(montar(c, id, endereco), 'Comprovante ' + codigo(c.codigo));
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    a.download = 'comprovante-' + c.codigo + '.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  window.IntelIProvaPdf = { montar: montar, gerar: gerar, baixar: baixar, codigo: codigo };
})();
