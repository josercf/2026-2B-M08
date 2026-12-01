// Tela compartilhada da prova (ADR-022): captura no navegador do aluno.
//
// O aluno autoriza a captura da tela inteira (getDisplayMedia). Daí em diante:
//   - a cada 10 segundos uma miniatura em JPEG vai para o banco, que guarda só
//     a última de cada participante;
//   - enquanto o professor olha este aluno, a imagem vai maior, a cada 3 segundos;
//   - quando o professor pede o vídeo ao vivo, o navegador abre uma conexão
//     WebRTC direta com o painel. A sinalização (oferta e resposta) passa pelo
//     banco, na mesma consulta periódica; o vídeo não passa.
//
// Parar o compartilhamento pelo navegador chama aoParar, e a tela do aluno
// trata isso como ocorrência.
//
//   IntelIProvaTela.criar({ dados, id, simulada, recusada, aoParar }) -> {
//     suporte(), ativa(), iniciar() -> Promise, parar(), interromper() }
//
// simulada troca a captura por um canvas (testes e ensaio sem janela);
// recusada faz o pedido falhar, como quando o aluno nega a permissão.
(function () {
  'use strict';

  var MINIATURA = { largura: 560, qualidade: 0.45, intervalo: 10000 };
  var DETALHE = { largura: 1100, qualidade: 0.5, intervalo: 3000 };
  var SINAL = 3000;
  var GELO = 2500;

  function esperarGelo(pc) {
    return new Promise(function (resolve) {
      if (pc.iceGatheringState === 'complete') { resolve(); return; }
      var relogio = setTimeout(resolve, GELO);
      pc.addEventListener('icegatheringstatechange', function () {
        if (pc.iceGatheringState === 'complete') { clearTimeout(relogio); resolve(); }
      });
    });
  }

  function servidores(simulada) {
    return simulada ? [] : [{ urls: 'stun:stun.l.google.com:19302' }];
  }

  function criar(o) {
    var fluxo = null, video = null, falso = null;
    var canvas = document.createElement('canvas');
    var relogios = [];
    var pc = null, atendido = 0, detalhe = false;
    var ultima = '', ultimaEm = 0, enviando = false;

    function suporte() {
      return Boolean(o.simulada) || Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
    }

    function faixa() { return fluxo ? fluxo.getVideoTracks()[0] : null; }
    function ativa() { var f = faixa(); return Boolean(f) && f.readyState === 'live'; }

    // Captura de ensaio: um canvas com um contador, para que as imagens mudem.
    function simular() {
      var tela = document.createElement('canvas');
      tela.width = 640; tela.height = 360;
      var estilo = getComputedStyle(document.documentElement);
      var ctx = tela.getContext('2d');
      var n = 0;
      function pintar() {
        ctx.fillStyle = estilo.getPropertyValue('--seg-primaria');
        ctx.fillRect(0, 0, 640, 360);
        ctx.fillStyle = estilo.getPropertyValue('--inteli-branco');
        ctx.fillRect(20 + (n * 37) % 560, 150, 40, 40);
        n += 1;
      }
      pintar();
      falso = setInterval(pintar, 250);
      return tela.captureStream(5);
    }

    function obter() {
      if (o.recusada) return Promise.reject(new Error('O compartilhamento da tela foi recusado.'));
      if (o.simulada) return Promise.resolve(simular());
      return navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false })
        .catch(function (erro) {
          if (erro && erro.name === 'NotAllowedError') {
            throw new Error('O compartilhamento da tela foi recusado. Se o navegador não mostrou o seletor, ' +
                            'libere a gravação de tela para ele nas configurações do sistema.');
          }
          throw new Error('O navegador não conseguiu capturar a tela (' + ((erro && erro.name) || 'erro') + ').');
        });
    }

    function iniciar() {
      if (ativa()) return Promise.resolve();
      if (!suporte()) return Promise.reject(new Error('Este navegador não compartilha a tela.'));
      limpar();
      return obter().then(function (f) {
        var t = f.getVideoTracks()[0];
        var ajustes = t && t.getSettings ? t.getSettings() : {};
        if (!t) throw new Error('O navegador não entregou a imagem da tela.');
        if (ajustes.displaySurface && ajustes.displaySurface !== 'monitor') {
          t.stop();
          throw new Error('Foi compartilhada uma janela ou uma aba. Compartilhe de novo e escolha "Tela inteira".');
        }
        fluxo = f;
        try { t.contentHint = 'detail'; } catch (e) { /* navegador sem contentHint */ }
        t.addEventListener('ended', interromper);
        video = document.createElement('video');
        video.className = 'pv-captura';
        video.muted = true;
        video.playsInline = true;
        video.srcObject = f;
        document.body.appendChild(video);
        video.play().catch(function () {});
        video.addEventListener('loadeddata', function () { fotografar(true); });
        relogios.push(setInterval(function () { fotografar(false); }, 1000));
        relogios.push(setInterval(sinalizar, SINAL));
        sinalizar();
      });
    }

    function limpar() {
      relogios.forEach(clearInterval);
      relogios = [];
      if (falso) { clearInterval(falso); falso = null; }
      if (pc) { try { pc.close(); } catch (e) { /* já fechada */ } pc = null; }
      if (fluxo) fluxo.getTracks().forEach(function (t) { t.removeEventListener('ended', interromper); t.stop(); });
      if (video) { video.srcObject = null; video.remove(); video = null; }
      fluxo = null;
      ultima = '';
      ultimaEm = 0;
      detalhe = false;
    }

    function parar() { limpar(); }

    // O compartilhamento acabou sem a página pedir: o aluno parou pelo navegador.
    function interromper() {
      if (!fluxo) return;
      limpar();
      if (o.aoParar) o.aoParar();
    }

    function fotografar(forcar) {
      var id = o.id();
      if (!id || !ativa() || enviando || !video || !video.videoWidth) return;
      var modo = detalhe ? DETALHE : MINIATURA;
      if (!forcar && Date.now() - ultimaEm < modo.intervalo) return;
      var largura = Math.min(modo.largura, video.videoWidth);
      canvas.width = largura;
      canvas.height = Math.round(largura * video.videoHeight / video.videoWidth);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      var imagem = canvas.toDataURL('image/jpeg', modo.qualidade);
      ultimaEm = Date.now();
      if (imagem === ultima) return;
      enviando = true;
      o.dados.telaEnviar(id, imagem).then(function () {
        enviando = false;
        ultima = imagem;
      }, function (erro) {
        enviando = false;
        if (/captura fechada/.test(erro.message)) parar();
      });
    }

    function sinalizar() {
      var id = o.id();
      if (!id || !ativa()) return;
      o.dados.telaSinal(id, null, null).then(function (r) {
        if (!ativa() || !r) return;
        if (Boolean(r.detalhe) !== detalhe) { detalhe = Boolean(r.detalhe); if (detalhe) fotografar(true); }
        if (r.pedido > atendido) { atender(r.pedido); return; }
        if (r.resposta && pc && pc.signalingState === 'have-local-offer') {
          pc.setRemoteDescription({ type: 'answer', sdp: r.resposta }).catch(function () {});
        }
      }, function (erro) {
        if (/captura fechada/.test(erro.message)) parar();
      });
    }

    // Vídeo ao vivo: este lado oferece, com a faixa da tela, e o painel responde.
    function atender(pedido) {
      atendido = pedido;
      if (!window.RTCPeerConnection) return;
      if (pc) { try { pc.close(); } catch (e) { /* já fechada */ } }
      var minha = pc = new RTCPeerConnection({ iceServers: servidores(o.simulada) });
      minha.addTrack(faixa(), fluxo);
      minha.createOffer().then(function (oferta) { return minha.setLocalDescription(oferta); })
        .then(function () { return esperarGelo(minha); })
        .then(function () {
          if (pc !== minha || !o.id()) return;
          return o.dados.telaSinal(o.id(), pedido, minha.localDescription.sdp);
        }).catch(function () {});
    }

    return { suporte: suporte, ativa: ativa, iniciar: iniciar, parar: parar, interromper: interromper };
  }

  window.IntelIProvaTela = { criar: criar, esperarGelo: esperarGelo, servidores: servidores };
})();
