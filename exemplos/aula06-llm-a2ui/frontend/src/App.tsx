import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {A2uiSurface, MarkdownContext, type ReactCatalogComponent} from '@a2ui/react';
import {MessageProcessor, type ActionPayload, type SurfaceModel} from '@a2ui/web_core/v1_0';
import {renderMarkdown} from '@a2ui/markdown-it';
import {catalogo} from './a2ui/catalogo';
import {api, type Chamada, type Passo, type RespostaAgente} from './api';

type Fala = {autor: 'voce' | 'agente'; texto: string};
type Registro = {id: number; direcao: 'agente → tela' | 'tela → agente' | 'erro'; tipo: string; json: unknown};

const EXEMPLOS = [
  'Sou moderado, tenho 50 mil para 5 anos. Quero Itaú, Vale, Petrobras, WEG e o BOVA11.',
  'Compare os três perfis',
  'Qual o risco de cada ativo da carteira?',
  'Devo comprar PETR4 amanhã?',
];

const tipoDaMensagem = (m: Record<string, unknown>) => Object.keys(m).find(k => k !== 'version') ?? '?';

export function App() {
  const [sessao, setSessao] = useState('');
  const [superficies, setSuperficies] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [conversa, setConversa] = useState<Fala[]>([]);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [passos, setPassos] = useState<Passo[]>([]);
  const [custos, setCustos] = useState<{total_usd: number; chamadas: number; registros: Chamada[]; teto_usd: number} | null>(null);
  const [precos, setPrecos] = useState<{modelos: {modelo: string; entrada_por_milhao: number; saida_por_milhao: number; custo_de_1_interpretacao: number}[]} | null>(null);
  const [mercado, setMercado] = useState<{descricao: string; modo_offline: boolean; provedor: string} | null>(null);
  const [aba, setAba] = useState<'protocolo' | 'passos' | 'custos'>('protocolo');
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const contador = useRef(0);
  const caixaDasFalas = useRef<HTMLDivElement>(null);
  const sessaoRef = useRef('');
  const enviarAcaoRef = useRef<(a: ActionPayload) => void>(() => {});

  const registrar = useCallback((direcao: Registro['direcao'], tipo: string, json: unknown) => {
    setRegistros(r => [{id: ++contador.current, direcao, tipo, json}, ...r].slice(0, 80));
  }, []);

  // O processador recebe as mensagens A2UI e mantém o estado das telas.
  // O segundo argumento é o "ouvinte de ações": todo clique em botão com action.event chega aqui.
  const [processador] = useState(
    () => new MessageProcessor<ReactCatalogComponent>([catalogo as never], acao => enviarAcaoRef.current(acao), {
      errorHandler: erro => registrar('erro', 'error', erro),
      reportErrorsOnly: true,
    }),
  );

  useEffect(() => {
    const atualizar = () => setSuperficies(Array.from(processador.model.surfacesMap.values()));
    const a = processador.onSurfaceCreated(atualizar);
    const b = processador.onSurfaceDeleted(atualizar);
    return () => { a.unsubscribe(); b.unsubscribe(); };
  }, [processador]);

  const aplicar = useCallback(async (resp: RespostaAgente) => {
    sessaoRef.current = resp.sessao;
    setSessao(resp.sessao);
    setPassos(resp.passos);
    for (const m of resp.mensagens) {
      registrar('agente → tela', tipoDaMensagem(m), m);
      processador.processMessages(m as never);
      await new Promise(ok => setTimeout(ok, 90)); // devagar de propósito, para ver o protocolo
    }
    if (resp.fala) setConversa(c => [...c, {autor: 'agente', texto: resp.fala}]);
    api.custos().then(setCustos);
  }, [processador, registrar]);

  const executar = useCallback(async (tarefa: () => Promise<RespostaAgente>) => {
    setOcupado(true);
    try { await aplicar(await tarefa()); }
    catch (e) { setConversa(c => [...c, {autor: 'agente', texto: `Erro: ${(e as Error).message}`}]); }
    finally { setOcupado(false); }
  }, [aplicar]);

  enviarAcaoRef.current = (acao: ActionPayload) => {
    const envelope = {version: '1.0', action: acao};
    registrar('tela → agente', 'action', envelope);
    const legenda = (acao as {userMessage?: string}).userMessage ?? `Clique: ${acao.name}`;
    setConversa(c => [...c, {autor: 'voce', texto: legenda}]);
    executar(() => api.acao(sessaoRef.current, envelope));
  };

  useEffect(() => {
    const caixa = caixaDasFalas.current;
    if (caixa) caixa.scrollTop = caixa.scrollHeight;
  }, [conversa, ocupado]);

  const iniciou = useRef(false);
  useEffect(() => {
    if (iniciou.current) return;
    iniciou.current = true;
    api.mercado().then(setMercado);
    api.precos().then(setPrecos);
    executar(() => api.iniciar());
  }, [executar]);

  const enviarTexto = (e?: FormEvent, conteudo?: string) => {
    e?.preventDefault();
    const t = (conteudo ?? texto).trim();
    if (!t || ocupado) return;
    setConversa(c => [...c, {autor: 'voce', texto: t}]);
    setTexto('');
    executar(() => api.mensagem(sessaoRef.current, t));
  };

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <header className="topo">
        <div>
          <strong>Simulador de Carteiras</strong> <span className="sub">Markowitz em Python · interpretação com LLM · tela pelo protocolo A2UI</span>
        </div>
        <div className="selos">
          {mercado && <span className="selo ok" title={mercado.descricao}>dados do acervo</span>}
          {mercado && <span className={mercado.modo_offline ? 'selo alerta' : 'selo ok'}>
            {mercado.modo_offline ? 'LLM offline' : `LLM via ${mercado.provedor}`}</span>}
          {custos && <span className="selo">gasto: US$ {custos.total_usd.toFixed(5)}</span>}
          <span className="selo">sessão {sessao || '...'}</span>
        </div>
      </header>

      <main className="grade-principal">
        <section className="palco">
          <div className="chat">
            <div className="falas" ref={caixaDasFalas}>
              {conversa.map((f, i) => <p key={i} className={`fala ${f.autor}`}>{f.texto}</p>)}
              {ocupado && <p className="fala agente pensando">pensando…</p>}
            </div>
            <form onSubmit={enviarTexto} className="entrada">
              <input value={texto} onChange={e => setTexto(e.target.value)} placeholder="Escreva para o agente…" disabled={ocupado} />
              <button disabled={ocupado}>Enviar</button>
            </form>
            <div className="exemplos">
              {EXEMPLOS.map(x => <button key={x} onClick={() => enviarTexto(undefined, x)} disabled={ocupado}>{x}</button>)}
            </div>
          </div>
          {superficies.slice().reverse().map(s => (
            <div className="superficie" key={s.id}>
              <span className="etiqueta">surfaceId: {s.id}</span>
              <A2uiSurface surface={s} />
            </div>
          ))}
        </section>

        <aside className="bastidores">
          <nav className="abas">
            <button className={aba === 'protocolo' ? 'ativa' : ''} onClick={() => setAba('protocolo')}>Protocolo A2UI</button>
            <button className={aba === 'passos' ? 'ativa' : ''} onClick={() => setAba('passos')}>Passo a passo</button>
            <button className={aba === 'custos' ? 'ativa' : ''} onClick={() => setAba('custos')}>Custos</button>
          </nav>

          {aba === 'protocolo' && (
            <ol className="log">
              {registros.map(r => (
                <li key={r.id} className={r.direcao === 'tela → agente' ? 'sobe' : r.direcao === 'erro' ? 'erro' : 'desce'}>
                  <details>
                    <summary><b>{r.direcao}</b> <code>{r.tipo}</code> {resumo(r.json)}</summary>
                    <pre>{JSON.stringify(r.json, null, 2)}</pre>
                  </details>
                </li>
              ))}
            </ol>
          )}

          {aba === 'passos' && (
            <ol className="passos">
              {passos.map((p, i) => (
                <li key={i}><span className={`quem ${p.quem}`}>{p.quem}</span> <b>{p.etapa}</b>
                  {p.ms > 0 && <span className="ms"> {p.ms} ms</span>}<div className="detalhe">{p.detalhe}</div></li>
              ))}
            </ol>
          )}

          {aba === 'custos' && (
            <div className="custos">
              {custos && <p>Total desta execução: <b>US$ {custos.total_usd.toFixed(5)}</b> em {custos.chamadas} chamadas (teto US$ {custos.teto_usd.toFixed(2)})</p>}
              <table>
                <thead><tr><th>tarefa</th><th>modelo</th><th>tokens</th><th>US$</th><th>ms</th></tr></thead>
                <tbody>
                  {custos?.registros.slice().reverse().map((c, i) => (
                    <tr key={i} className={c.cache ? 'cache' : ''}>
                      <td>{c.tarefa}{c.tentativas > 1 && <small> ({c.tentativas} tentativas)</small>}</td>
                      <td>{c.cache ? 'cache' : c.modelo}</td>
                      <td>{c.tokens_entrada + c.tokens_saida}</td>
                      <td>{c.custo_usd.toFixed(5)}</td>
                      <td>{c.latencia_ms}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <h4>Quanto custaria 1 interpretação (2.000 tokens de entrada + 800 de saída)</h4>
              <table>
                <thead><tr><th>modelo</th><th>US$/1M entrada</th><th>US$/1M saída</th><th>1 chamada</th><th>4.000 chamadas</th></tr></thead>
                <tbody>
                  {precos?.modelos.map(m => (
                    <tr key={m.modelo}><td>{m.modelo}</td><td>{m.entrada_por_milhao}</td><td>{m.saida_por_milhao}</td>
                      <td>{m.custo_de_1_interpretacao.toFixed(5)}</td><td>{(m.custo_de_1_interpretacao * 4000).toFixed(2)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="nota">Preços lidos ao vivo da API pública da OpenRouter. 4.000 chamadas = estimativa da turma inteira no case de créditos.</p>
            </div>
          )}
        </aside>
      </main>
    </MarkdownContext.Provider>
  );
}

function resumo(json: unknown): string {
  const m = json as Record<string, Record<string, unknown>>;
  const corpo = Object.entries(m).find(([k]) => k !== 'version')?.[1] ?? {};
  if ('surfaceId' in corpo && 'path' in corpo) return `${corpo.surfaceId} ${corpo.path}`;
  if ('components' in corpo) return `${corpo.surfaceId} · ${(corpo.components as unknown[]).length} componentes`;
  if ('name' in corpo) return String(corpo.name);
  if ('surfaceId' in corpo) return String(corpo.surfaceId);
  return '';
}
