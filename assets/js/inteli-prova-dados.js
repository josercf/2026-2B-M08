// Camada de dados da prova em tela cheia (prova/index.html e prova/admin.html).
// As duas telas falam só com esta interface, e ela escolhe entre o Supabase
// (aplicação real) e a memória (testes e ensaio sem rede, com ?prova-demo=1).
//
//   IntelIProvaDados.criar() -> backend com:
//     entrar(sessao, nome)                     -> Promise<id do participante>
//     estado(id, telaCheia, emFoco)            -> Promise<estado da sessão e do participante>
//     questoes(id)                             -> Promise<{questoes, respostas}>
//     responder(id, ordem, opcao, texto)       -> Promise
//     ocorrencia(id, tipo)                     -> Promise<situação>
//     entregar(id)                             -> Promise
//     comprovante(id)                          -> Promise<selo e respostas de quem entregou>
//     verificar(codigo)                        -> Promise<{encontrado, ...}> (pública)
//     iniciar(chave, sessao)                   -> Promise
//     tempo(chave, sessao, minutos)            -> Promise
//     encerrar(chave, sessao)                  -> Promise
//     liberar(chave, id)                       -> Promise
//     painel(chave, sessao)                    -> Promise<{sessao, participantes}>
//     respostas(chave, sessao)                 -> Promise<{questoes, participantes}>
//     nota(chave, id, ordem, pontos, comentario) -> Promise
//     telaEnviar(id, imagem)                   -> Promise (tela compartilhada, ADR-022)
//     telaSinal(id, pedido, oferta)            -> Promise<{pedido, resposta, detalhe}>
//     telas(chave, sessao, desde)              -> Promise<[{id, enviada_em, sem_tela, imagem}]>
//     telaPedir(chave, id)                     -> Promise<número do pedido>
//     telaAdminSinal(chave, id, pedido, resposta) -> Promise<{pedido, oferta}>
//
// A versão Supabase usa as funções de exemplos/prova-supabase/prova.sql e não
// lê nem escreve em tabela nenhuma. As questões e o gabarito da aplicação real
// existem só no banco. O modo de memória repete as regras do banco sobre três
// questões de ensaio, com ?prova-demo-min=<minutos> para a duração.
(function () {
  'use strict';

  function demo() {
    return /[?&]prova-demo=1/.test(window.location.search);
  }

  // ----------------------------------------------------------- Supabase

  function supabase() {
    var cfg = window.IntelIQuizConfig || {};
    var cabecalhos = { apikey: cfg.chave, Authorization: 'Bearer ' + cfg.chave, 'Content-Type': 'application/json' };

    // Chamada direta ao PostgREST, sem biblioteca: a prova não depende de CDN.
    function rpc(nome, args) {
      return fetch(cfg.url + '/rest/v1/rpc/' + nome, {
        method: 'POST', headers: cabecalhos, body: JSON.stringify(args), cache: 'no-store'
      }).then(function (r) {
        return r.text().then(function (texto) {
          var corpo = null;
          try { corpo = texto ? JSON.parse(texto) : null; } catch (e) { corpo = null; }
          if (!r.ok) throw new Error((corpo && corpo.message) || ('erro ' + r.status));
          return corpo;
        });
      });
    }

    return {
      tipo: 'supabase',
      entrar: function (sessao, nome) { return rpc('prova_entrar', { p_sessao: sessao, p_nome: nome }); },
      estado: function (id, telaCheia, emFoco) {
        return rpc('prova_estado', { p_participante: id, p_tela_cheia: telaCheia, p_em_foco: emFoco });
      },
      questoes: function (id) { return rpc('prova_questoes_do_aluno', { p_participante: id }); },
      responder: function (id, ordem, opcao, texto) {
        return rpc('prova_responder', {
          p_participante: id, p_ordem: ordem,
          p_opcao: opcao === undefined ? null : opcao, p_texto: texto === undefined ? null : texto
        });
      },
      ocorrencia: function (id, tipo) { return rpc('prova_ocorrencia', { p_participante: id, p_tipo: tipo }); },
      entregar: function (id) { return rpc('prova_entregar', { p_participante: id }); },
      comprovante: function (id) { return rpc('prova_comprovante', { p_participante: id }); },
      verificar: function (codigo) { return rpc('prova_verificar', { p_codigo: codigo }); },
      iniciar: function (chave, sessao) { return rpc('prova_admin_iniciar', { p_chave: chave, p_sessao: sessao }); },
      tempo: function (chave, sessao, minutos) {
        return rpc('prova_admin_tempo', { p_chave: chave, p_sessao: sessao, p_minutos: minutos });
      },
      encerrar: function (chave, sessao) { return rpc('prova_admin_encerrar', { p_chave: chave, p_sessao: sessao }); },
      liberar: function (chave, id) { return rpc('prova_admin_liberar', { p_chave: chave, p_participante: id }); },
      painel: function (chave, sessao) { return rpc('prova_admin_painel', { p_chave: chave, p_sessao: sessao }); },
      respostas: function (chave, sessao) { return rpc('prova_admin_respostas', { p_chave: chave, p_sessao: sessao }); },
      nota: function (chave, id, ordem, pontos, comentario) {
        return rpc('prova_admin_nota', {
          p_chave: chave, p_participante: id, p_ordem: ordem, p_pontos: pontos, p_comentario: comentario || null
        });
      },
      telaEnviar: function (id, imagem) { return rpc('prova_tela_enviar', { p_participante: id, p_imagem: imagem }); },
      telaSinal: function (id, pedido, oferta) {
        return rpc('prova_tela_sinal', { p_participante: id, p_pedido: pedido, p_oferta: oferta });
      },
      telas: function (chave, sessao, desde) {
        return rpc('prova_admin_telas', { p_chave: chave, p_sessao: sessao, p_desde: desde || null });
      },
      telaPedir: function (chave, id) { return rpc('prova_admin_tela_pedir', { p_chave: chave, p_participante: id }); },
      telaAdminSinal: function (chave, id, pedido, resposta) {
        return rpc('prova_admin_tela_sinal', { p_chave: chave, p_participante: id, p_pedido: pedido, p_resposta: resposta });
      }
    };
  }

  // ------------------------------------------------------------ memória

  var QUESTOES_DE_ENSAIO = [
    {
      ordem: 1, tipo: 'objetiva', correta: 1, pontos: 0.5,
      conteudo: {
        titulo: 'Ensaio: soma de uma lista',
        blocos: [
          { tipo: 'p', texto: 'Questão de ensaio. O trecho abaixo roda sem erro.' },
          { tipo: 'codigo', texto: 'pesos = [0.5, 0.3, 0.2]\nprint(sum(pesos))' }
        ],
        enunciado: 'Assinale o valor impresso.',
        alternativas: ['`0.5`', '`1.0`', '`3`', '`[0.5, 0.3, 0.2]`']
      }
    },
    {
      ordem: 2, tipo: 'objetiva', correta: 2, pontos: 0.5,
      conteudo: {
        titulo: 'Ensaio: tamanho de uma lista',
        blocos: [{ tipo: 'codigo', texto: 'ativos = ["AAA3", "BBB4"]\nprint(len(ativos))' }],
        enunciado: 'Assinale o valor impresso.',
        alternativas: ['`0`', '`1`', '`2`', '`4`']
      }
    },
    {
      ordem: 3, tipo: 'discursiva', correta: null, pontos: 1, rubrica: 'Rubrica de ensaio.',
      conteudo: {
        titulo: 'Ensaio: justificativa',
        blocos: [{ tipo: 'p', texto: 'Questão de ensaio, com resposta escrita.' }],
        enunciado: 'Explique em duas linhas por que os pesos de uma carteira somam 1.'
      }
    }
  ];

  // Estado guardado em localStorage: as páginas de aluno e a do professor,
  // abertas no mesmo navegador, enxergam a mesma sala, como no Supabase.
  function memoria() {
    var CHAVE = 'inteli-prova-demo';
    var FOLGA = 20000;
    var minutos = Number(new URLSearchParams(window.location.search).get('prova-demo-min')) || 90;

    function ler() {
      try { return JSON.parse(localStorage.getItem(CHAVE)) || { sessoes: {}, participantes: [], ocorrencias: [], notas: [] }; }
      catch (e) { return { sessoes: {}, participantes: [], ocorrencias: [], notas: [] }; }
    }
    function gravar(e) { localStorage.setItem(CHAVE, JSON.stringify(e)); }
    function id() { return 'm' + Math.random().toString(36).slice(2, 10); }
    function agora() { return new Date().toISOString(); }
    function sessaoDe(e, nome) {
      if (!e.sessoes[nome]) {
        e.sessoes[nome] = { estado: 'espera', titulo: 'Prova de ensaio', duracao_min: minutos, iniciada_em: null, termina_em: null };
      }
      return e.sessoes[nome];
    }
    function participante(e, pid) {
      var p = e.participantes.filter(function (x) { return x.id === pid; })[0];
      if (!p) throw new Error('participante não encontrado');
      return p;
    }
    function respondidas(p) {
      return Object.keys(p.respostas).filter(function (k) {
        var r = p.respostas[k];
        return (r.opcao !== null && r.opcao !== undefined) || (r.texto || '').trim().length > 0;
      }).length;
    }
    function lista(p) {
      return Object.keys(p.respostas).map(function (k) {
        return { ordem: Number(k), opcao: p.respostas[k].opcao, texto: p.respostas[k].texto };
      });
    }
    function telaDe(e, pid) {
      e.telas = e.telas || {};
      if (!e.telas[pid]) e.telas[pid] = { imagem: null, enviada_em: null, vista_em: agora(), pedido: 0, oferta: null, resposta: null, detalhe_ate: null };
      return e.telas[pid];
    }
    function exigir(chave) { if (!chave || chave === 'errada') throw new Error('chave do professor inválida'); }
    function operar(f) {
      return new Promise(function (resolve, reject) {
        try { var e = ler(); var saida = f(e); gravar(e); resolve(saida); } catch (erro) { reject(erro); }
      });
    }
    // Selo do modo de ensaio: as mesmas contas de exemplos/prova-supabase/prova.sql,
    // com um segredo fixo, que aqui não protege nada.
    function hex(buffer) {
      return Array.prototype.map.call(new Uint8Array(buffer), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
    }
    function sha256(texto) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)).then(hex);
    }
    function hmac(texto) {
      var enc = new TextEncoder();
      return crypto.subtle.importKey('raw', enc.encode('segredo-de-ensaio'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
        .then(function (k) { return crypto.subtle.sign('HMAC', k, enc.encode(texto)); }).then(hex);
    }
    function linhaDe(p) {
      return Promise.all(QUESTOES_DE_ENSAIO.map(function (q) {
        var r = p.respostas[q.ordem] || {};
        if (q.tipo === 'objetiva') {
          return Promise.resolve(q.ordem + ':' + (r.opcao === null || r.opcao === undefined ? '-' : String.fromCharCode(65 + r.opcao)));
        }
        if (!(r.texto || '').trim()) return Promise.resolve(q.ordem + ':-');
        return sha256(r.texto).then(function (h) { return q.ordem + ':' + h; });
      })).then(function (partes) { return partes.join(';'); });
    }
    function quando(iso) { return iso.slice(0, 19) + 'Z'; }
    function selar(pid) {
      var e = ler();
      var p = participante(e, pid);
      if (p.estado !== 'entregue' || !p.entregue_em) return Promise.reject(new Error('prova não entregue'));
      var ja = (e.comprovantes || []).filter(function (c) { return c.participante === pid && c.entregue_em === p.entregue_em; })[0];
      if (ja) return Promise.resolve(ja);
      var selo = { participante: pid, entregue_em: p.entregue_em };
      return linhaDe(p).then(function (linha) { selo.respostas = linha; return sha256(linha); }).then(function (h) {
        selo.sha256 = h;
        return hmac(p.sessao + '|' + p.nome + '|' + quando(p.entregue_em) + '|' + h);
      }).then(function (a) {
        selo.assinatura = a;
        selo.codigo = a.slice(0, 20).toUpperCase();
        var atual = ler();
        atual.comprovantes = (atual.comprovantes || []).filter(function (c) { return c.participante !== pid; });
        atual.comprovantes.push(selo);
        gravar(atual);
        return selo;
      });
    }

    function semGabarito(q) { return { ordem: q.ordem, tipo: q.tipo, conteudo: q.conteudo, pontos: q.pontos }; }

    return {
      tipo: 'memoria',
      entrar: function (sessao, nome) { return operar(function (e) {
        var s = sessaoDe(e, sessao);
        if (s.estado === 'encerrada') throw new Error('prova encerrada');
        if ((nome || '').trim().length < 3) throw new Error('informe o nome completo');
        var p = { id: id(), sessao: sessao, nome: nome.trim().slice(0, 80), estado: 'ativo', bloqueios: 0,
                  tela_cheia: false, em_foco: false, visto_em: agora(), comecou_em: null, entregue_em: null, respostas: {} };
        e.participantes.push(p);
        return p.id;
      }); },
      estado: function (pid, telaCheia, emFoco) { return operar(function (e) {
        var p = participante(e, pid);
        var s = sessaoDe(e, p.sessao);
        p.visto_em = agora(); p.tela_cheia = Boolean(telaCheia); p.em_foco = Boolean(emFoco);
        return { sessao: s.estado, titulo: s.titulo, duracao_min: s.duracao_min, agora: agora(), termina_em: s.termina_em,
                 situacao: p.estado, nome: p.nome, bloqueios: p.bloqueios, comecou: Boolean(p.comecou_em),
                 questoes: QUESTOES_DE_ENSAIO.length, respondidas: respondidas(p) };
      }); },
      questoes: function (pid) { return operar(function (e) {
        var p = participante(e, pid);
        var s = sessaoDe(e, p.sessao);
        if (s.estado !== 'aberta') throw new Error('prova fechada');
        if (p.estado !== 'ativo') throw new Error('participante ' + p.estado);
        p.comecou_em = p.comecou_em || agora();
        return { questoes: QUESTOES_DE_ENSAIO.map(semGabarito), respostas: lista(p) };
      }); },
      responder: function (pid, ordem, opcao, texto) { return operar(function (e) {
        var p = participante(e, pid);
        var s = sessaoDe(e, p.sessao);
        if (s.estado !== 'aberta' || Date.now() > Date.parse(s.termina_em) + FOLGA) throw new Error('prova fechada');
        if (p.estado !== 'ativo') throw new Error('participante ' + p.estado);
        var q = QUESTOES_DE_ENSAIO.filter(function (x) { return x.ordem === ordem; })[0];
        if (!q) throw new Error('questão inexistente');
        var r = p.respostas[ordem] || { opcao: null, texto: null };
        if (q.tipo === 'objetiva') r.opcao = opcao === undefined ? null : opcao;
        else r.texto = String(texto || '').slice(0, 6000);
        p.respostas[ordem] = r;
        return agora();
      }); },
      ocorrencia: function (pid, tipo) { return operar(function (e) {
        var p = participante(e, pid);
        var s = sessaoDe(e, p.sessao);
        if (s.estado !== 'aberta' || p.estado === 'entregue' || !p.comecou_em) return p.estado;
        e.ocorrencias.push({ participante: pid, tipo: tipo, em: agora() });
        if (p.estado === 'ativo') { p.estado = 'bloqueado'; p.bloqueios += 1; }
        return 'bloqueado';
      }); },
      entregar: function (pid) { return operar(function (e) {
        var p = participante(e, pid);
        if (p.comecou_em) { p.estado = 'entregue'; p.entregue_em = p.entregue_em || agora(); }
      }); },
      comprovante: function (pid) {
        return selar(pid).then(function (c) {
          var e = ler();
          var p = participante(e, pid);
          return {
            titulo: sessaoDe(e, p.sessao).titulo, nome: p.nome, entregue_em: c.entregue_em, bloqueios: p.bloqueios,
            codigo: c.codigo, respostas: c.respostas, sha256: c.sha256, assinatura: c.assinatura,
            itens: QUESTOES_DE_ENSAIO.map(function (q) {
              var r = p.respostas[q.ordem] || {};
              return { ordem: q.ordem, tipo: q.tipo, titulo: q.conteudo.titulo,
                       alternativas: (q.conteudo.alternativas || []).length,
                       opcao: r.opcao === undefined ? null : r.opcao, texto: r.texto || null };
            })
          };
        });
      },
      verificar: function (codigo) {
        var limpo = String(codigo || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
        var e = ler();
        var c = (e.comprovantes || []).filter(function (x) { return x.codigo === limpo; })[0];
        if (!c) return Promise.resolve({ encontrado: false });
        var p = participante(e, c.participante);
        return linhaDe(p).then(sha256).then(function (h) {
          return hmac(p.sessao + '|' + p.nome + '|' + quando(c.entregue_em) + '|' + c.sha256).then(function (a) {
            return { encontrado: true, titulo: sessaoDe(e, p.sessao).titulo, nome: p.nome, entregue_em: c.entregue_em,
                     codigo: c.codigo, sha256: c.sha256, assinatura: c.assinatura,
                     respostas_conferem: h === c.sha256, assinatura_confere: a === c.assinatura };
          });
        });
      },
      iniciar: function (chave, sessao) { return operar(function (e) {
        exigir(chave);
        var s = sessaoDe(e, sessao);
        if (s.estado !== 'espera') throw new Error('a sessão não está em espera');
        s.estado = 'aberta'; s.iniciada_em = agora();
        s.termina_em = new Date(Date.now() + s.duracao_min * 60000).toISOString();
      }); },
      tempo: function (chave, sessao, min) { return operar(function (e) {
        exigir(chave);
        var s = sessaoDe(e, sessao);
        if (s.estado === 'aberta') s.termina_em = new Date(Date.parse(s.termina_em) + min * 60000).toISOString();
      }); },
      encerrar: function (chave, sessao) { return operar(function (e) {
        exigir(chave);
        var s = sessaoDe(e, sessao);
        if (s.estado === 'aberta') s.estado = 'encerrada';
        e.participantes.forEach(function (p) {
          if (p.sessao === sessao && p.comecou_em && p.estado !== 'entregue') { p.estado = 'entregue'; p.entregue_em = agora(); }
        });
      }); },
      liberar: function (chave, pid) { return operar(function (e) {
        exigir(chave);
        var p = participante(e, pid);
        p.estado = 'ativo'; p.entregue_em = null;
        e.comprovantes = (e.comprovantes || []).filter(function (c) { return c.participante !== pid; });
        e.ocorrencias.push({ participante: pid, tipo: 'liberado', em: agora() });
      }); },
      painel: function (chave, sessao) { return operar(function (e) {
        exigir(chave);
        var s = sessaoDe(e, sessao);
        return {
          sessao: { estado: s.estado, titulo: s.titulo, duracao_min: s.duracao_min, iniciada_em: s.iniciada_em,
                    termina_em: s.termina_em, agora: agora(), questoes: QUESTOES_DE_ENSAIO.length },
          participantes: e.participantes.filter(function (p) { return p.sessao === sessao; }).map(function (p) {
            return { id: p.id, nome: p.nome, situacao: p.estado, bloqueios: p.bloqueios, tela_cheia: p.tela_cheia,
                     em_foco: p.em_foco, sem_sinal: Math.round((Date.now() - Date.parse(p.visto_em)) / 1000),
                     comecou: Boolean(p.comecou_em), entregue_em: p.entregue_em, respondidas: respondidas(p),
                     ocorrencias: e.ocorrencias.filter(function (o) { return o.participante === p.id; }) };
          }).sort(function (a, b) { return a.nome.localeCompare(b.nome); })
        };
      }); },
      respostas: function (chave, sessao) { return operar(function (e) {
        exigir(chave);
        return {
          questoes: QUESTOES_DE_ENSAIO,
          participantes: e.participantes.filter(function (p) { return p.sessao === sessao; }).map(function (p) {
            var selo = (e.comprovantes || []).filter(function (c) { return c.participante === p.id; })[0] || {};
            return { id: p.id, nome: p.nome, situacao: p.estado, bloqueios: p.bloqueios, comecou: Boolean(p.comecou_em),
                     codigo: selo.codigo || null, sha256: selo.sha256 || null,
                     respostas: lista(p),
                     notas: e.notas.filter(function (n) { return n.participante === p.id; }) };
          }).sort(function (a, b) { return a.nome.localeCompare(b.nome); })
        };
      }); },
      nota: function (chave, pid, ordem, pontos, comentario) { return operar(function (e) {
        exigir(chave);
        var q = QUESTOES_DE_ENSAIO.filter(function (x) { return x.ordem === ordem; })[0];
        if (!q) throw new Error('questão inexistente');
        if (!(pontos >= 0 && pontos <= q.pontos)) throw new Error('nota fora de 0 a ' + q.pontos);
        e.notas = e.notas.filter(function (n) { return !(n.participante === pid && n.ordem === ordem); });
        e.notas.push({ participante: pid, ordem: ordem, pontos: pontos, comentario: comentario || null });
      }); },
      telaEnviar: function (pid, imagem) { return operar(function (e) {
        var p = participante(e, pid);
        if (sessaoDe(e, p.sessao).estado === 'encerrada' || p.estado === 'entregue') throw new Error('captura fechada');
        if (!/^data:image\/jpeg;base64,/.test(imagem || '') || imagem.length > 500000) throw new Error('imagem inválida');
        var t = telaDe(e, pid);
        t.imagem = imagem; t.enviada_em = agora(); t.vista_em = agora();
      }); },
      telaSinal: function (pid, pedido, oferta) { return operar(function (e) {
        var p = participante(e, pid);
        if (sessaoDe(e, p.sessao).estado === 'encerrada' || p.estado === 'entregue') throw new Error('captura fechada');
        var t = telaDe(e, pid);
        t.vista_em = agora();
        if (oferta && t.pedido === pedido) { t.oferta = oferta; t.resposta = null; }
        return { pedido: t.pedido, resposta: t.resposta, detalhe: Boolean(t.detalhe_ate && Date.parse(t.detalhe_ate) > Date.now()) };
      }); },
      telas: function (chave, sessao, desde) { return operar(function (e) {
        exigir(chave);
        var s = sessaoDe(e, sessao);
        e.telas = e.telas || {};
        var daSessao = e.participantes.filter(function (p) { return p.sessao === sessao && e.telas[p.id]; });
        if (s.estado === 'encerrada') { daSessao.forEach(function (p) { delete e.telas[p.id]; }); return []; }
        return daSessao.map(function (p) {
          var t = e.telas[p.id];
          var nova = t.enviada_em && (!desde || Date.parse(t.enviada_em) > Date.parse(desde));
          return { id: p.id, enviada_em: t.enviada_em, sem_tela: Math.round((Date.now() - Date.parse(t.vista_em)) / 1000),
                   imagem: nova ? t.imagem : null };
        });
      }); },
      telaPedir: function (chave, pid) { return operar(function (e) {
        exigir(chave);
        var t = (e.telas || {})[pid];
        if (!t) throw new Error('este aluno não está compartilhando a tela');
        t.pedido += 1; t.oferta = null; t.resposta = null;
        t.detalhe_ate = new Date(Date.now() + 15000).toISOString();
        return t.pedido;
      }); },
      telaAdminSinal: function (chave, pid, pedido, resposta) { return operar(function (e) {
        exigir(chave);
        var t = (e.telas || {})[pid];
        if (!t) return { pedido: null, oferta: null };
        t.detalhe_ate = new Date(Date.now() + 15000).toISOString();
        if (resposta && t.pedido === pedido) t.resposta = resposta;
        return { pedido: t.pedido, oferta: t.oferta };
      }); }
    };
  }

  window.IntelIProvaDados = {
    criar: function () {
      if (demo()) return memoria();
      if (!window.IntelIQuizConfig) throw new Error('sem configuração do banco da prova');
      return supabase();
    },
    demo: demo
  };
})();
