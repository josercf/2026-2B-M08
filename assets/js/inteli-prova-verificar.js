// Verificação pública do comprovante de respostas (prova/verificar.html, ADR-021).
// O veredito vem do servidor, que refaz as contas sobre o que está gravado. A
// conferência da linha de respostas é feita aqui, com o SHA-256 do navegador,
// para o aluno refazer a conta sem depender do servidor.
(function () {
  'use strict';

  var raiz = document.querySelector('.pv-verificar');
  if (!raiz) return;
  function $(s) { return raiz.querySelector(s); }
  function campo(nome, texto) { raiz.querySelector('[data-campo="' + nome + '"]').textContent = texto; }

  var dados;
  try { dados = window.IntelIProvaDados.criar(); }
  catch (e) { $('.pv-ver-form .pv-erro').textContent = e.message; return; }

  var atual = null;

  function verificar(codigo) {
    $('.pv-ver-form .pv-erro').textContent = '';
    $('.pv-ver-resultado').hidden = true;
    dados.verificar(codigo).then(function (r) {
      if (!r.encontrado) {
        $('.pv-ver-form .pv-erro').textContent = 'Código não encontrado. Um comprovante deixa de valer quando a prova é reaberta pelo professor.';
        return;
      }
      atual = r;
      var confere = r.respostas_conferem && r.assinatura_confere;
      var veredito = $('.pv-ver-veredito');
      veredito.dataset.confere = confere ? 'sim' : 'nao';
      veredito.textContent = confere
        ? 'Comprovante válido: as respostas gravadas e a assinatura conferem.'
        : 'Divergência: o que está gravado não confere com este comprovante.';
      campo('titulo', r.titulo);
      campo('nome', r.nome);
      campo('entregue', new Date(r.entregue_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (horário de Brasília)');
      campo('sha256', r.sha256);
      campo('assinatura', r.assinatura);
      campo('respostas', r.respostas_conferem ? 'conferem com o SHA-256 do comprovante' : 'foram alteradas depois da entrega');
      campo('assinatura-ok', r.assinatura_confere ? 'confere com o segredo do servidor' : 'não confere');
      $('.pv-ver-local').textContent = '';
      $('.pv-ver-resultado').hidden = false;
    }, function (e) { $('.pv-ver-form .pv-erro').textContent = 'Não foi possível verificar: ' + e.message; });
  }

  $('.pv-ver-form').addEventListener('submit', function (e) {
    e.preventDefault();
    verificar($('#pv-codigo').value);
  });

  $('.pv-ver-linha').addEventListener('submit', function (e) {
    e.preventDefault();
    var linha = $('#pv-linha').value.replace(/\s+/g, '');
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(linha)).then(function (buffer) {
      var hex = Array.prototype.map.call(new Uint8Array(buffer), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
      $('.pv-ver-local').textContent = hex === atual.sha256
        ? 'Confere: o SHA-256 calculado aqui é o do comprovante.'
        : 'Não confere. SHA-256 calculado aqui: ' + hex;
    });
  });

  var inicial = new URLSearchParams(window.location.search).get('c');
  if (inicial) { $('#pv-codigo').value = window.IntelIProvaPdf.codigo(inicial.replace(/[^0-9A-Fa-f]/g, '').toUpperCase()); verificar(inicial); }
})();
