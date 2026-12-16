import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {A2uiSurface, MarkdownContext, type ReactCatalogComponent} from '@a2ui/react';
import {MessageProcessor, type ActionPayload, type SurfaceModel} from '@a2ui/web_core/v1_0';
import {renderMarkdown} from '@a2ui/markdown-it';
import {catalogo} from './a2ui/catalogo';
import {api, type Chamada, type Passo, type RespostaAgente} from './api';
import logo from '../../../../assets/img/inteli-logo-positiva.svg';

type Fala = {autor: 'voce' | 'agente'; texto: string};
// O fio da conversa intercala falas e telas: cada tela A2UI aparece logo depois da fala que a trouxe.
type ItemDoFio = ({tipo: 'fala'} & Fala) | {tipo: 'tela'; id: string};
type Registro = {id: number; direcao: 'agente → tela' | 'tela → agente' | 'erro'; tipo: string; json: unknown};
type Etapa = 'objetivo' | 'carteira' | 'explorar';

// Progressive disclosure: as sugestões mudam conforme a etapa em que a pessoa está.
const SUGESTOES: Record<Etapa, string[]> = {
  objetivo: [
    'Sou moderado, tenho 50 mil para 5 anos. Quero Itaú, Vale, Petrobras, WEG e o BOVA11.',
    'Sou conservador, tenho 20 mil para 2 anos. Quero Itaú, Banco do Brasil, BOVA11 e IVVB11.',
  ],
  carteira: ['Qual o risco de cada ativo da carteira?', 'Compare os três perfis', 'Devo comprar PETR4 amanhã?'],
  explorar: ['Qual o retorno de cada ativo?', 'Compare os três perfis', 'Onde está o peso da carteira?'],
};

const ETAPAS: {id: Etapa; titulo: string; descricao: string}[] = [
  {id: 'objetivo', titulo: 'Conte seu objetivo', descricao: 'perfil, prazo, valor e ativos'},
  {id: 'carteira', titulo: 'Veja a carteira', descricao: 'a combinação com melhor risco e retorno'},
  {id: 'explorar', titulo: 'Explore', descricao: 'pergunte e compare'},
];

const ROTULOS: Record<string, {titulo: string; etapa: Etapa}> = {
  perfil: {titulo: 'Seu objetivo', etapa: 'objetivo'},
  resultado: {titulo: 'Sua carteira', etapa: 'carteira'},
  comparacao: {titulo: 'Comparação dos três perfis', etapa: 'explorar'},
  painel: {titulo: 'Resposta do agente', etapa: 'explorar'},
};

const rotuloDa = (id: string) => ROTULOS[id.replace(/_\d+$/, '')] ?? {titulo: 'Tela', etapa: 'explorar' as Etapa};
const tipoDaMensagem = (m: Record<string, unknown>) => Object.keys(m).find(k => k !== 'version') ?? '?';

export function App() {
  const [sessao, setSessao] = useState('');
  const [superficies, setSuperficies] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [fio, setFio] = useState<ItemDoFio[]>([]);
  const [assistente, setAssistente] = useState(true);
  const fimDoFio = useRef<HTMLDivElement>(null);
  const [registros, setRegistros] = useState<Registro[]>([]);
  const [passos, setPassos] = useState<Passo[]>([]);
  const [custos, setCustos] = useState<{total_usd: number; chamadas: number; registros: Chamada[]; teto_usd: number} | null>(null);
  const [precos, setPrecos] = useState<{modelos: {modelo: string; entrada_por_milhao: number; saida_por_milhao: number; custo_de_1_interpretacao: number}[]} | null>(null);
  const [mercado, setMercado] = useState<{descricao: string; modo_offline: boolean; provedor: string} | null>(null);
  const [bastidores, setBastidores] = useState(false);
  const [aba, setAba] = useState<'protocolo' | 'passos' | 'custos'>('protocolo');
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const contador = useRef(0);
  const sessaoRef = useRef('');
  const enviarAcaoRef = useRef<(a: ActionPayload) => void>(() => {});

  const registrar = useCallback((direcao: Registro['direcao'], tipo: string, json: unknown) => {
    setRegistros(r => [{id: ++contador.current, direcao, tipo, json}, ...r].slice(0, 80));
  }, []);

  // O processador recebe as mensagens A2UI e mantém o estado das telas.
  // O segundo argumento é o ouvinte de ações: todo clique em botão com action.event chega aqui.
  const [processador] = useState(
    () => new MessageProcessor<ReactCatalogComponent>([catalogo as never], acao => enviarAcaoRef.current(acao), {
      errorHandler: erro => registrar('erro', 'error', erro),
      reportErrorsOnly: true,
    }),
  );

  useEffect(() => {
    const atualizar = () => setSuperficies(Array.from(processador.model.surfacesMap.values()));
    const criada = processador.onSurfaceCreated(s => { atualizar(); setAberta(s.id); });
    const apagada = processador.onSurfaceDeleted(id => {
      atualizar();
      setFio(f => f.filter(x => !(x.tipo === 'tela' && x.id === (id as unknown as string))));
    });
    return () => { criada.unsubscribe(); apagada.unsubscribe(); };
  }, [processador]);

  const aplicar = useCallback(async (resp: RespostaAgente) => {
    sessaoRef.current = resp.sessao;
    setSessao(resp.sessao);
    setPassos(resp.passos);
    const criadas: string[] = [];
    const tocadas: string[] = [];
    for (const m of resp.mensagens) {
      const tipo = tipoDaMensagem(m);
      const corpo = (m as Record<string, {surfaceId?: string}>)[tipo];
      if (tipo === 'createSurface' && corpo?.surfaceId) criadas.push(corpo.surfaceId);
      if (tipo === 'updateDataModel' && corpo?.surfaceId) tocadas.push(corpo.surfaceId);
      registrar('agente → tela', tipo, m);
      processador.processMessages(m as never);
      await new Promise(ok => setTimeout(ok, 90)); // devagar de propósito, para ver o protocolo
    }
    // A tela criada ou atualizada por último é a que fica aberta no palco; as outras recolhem.
    const paraOFio = [...criadas.filter(id => id !== 'perfil'),
                      ...(criadas.length ? [] : tocadas)].filter((id, i, a) => a.indexOf(id) === i);
    setFio(f => {
      const sem = f.filter(x => !(x.tipo === 'tela' && paraOFio.includes(x.id)));
      const novos: ItemDoFio[] = [];
      if (resp.fala) novos.push({tipo: 'fala', autor: 'agente', texto: resp.fala});
      return [...sem, ...novos];
    });
    if (paraOFio.length) setAberta(paraOFio[paraOFio.length - 1]);
    api.custos().then(setCustos);
  }, [processador, registrar]);

  const executar = useCallback(async (tarefa: () => Promise<RespostaAgente>) => {
    setOcupado(true);
    try { await aplicar(await tarefa()); }
    catch (e) { setFio(f => [...f, {tipo: 'fala', autor: 'agente', texto: `Algo deu errado: ${(e as Error).message}`}]); }
    finally { setOcupado(false); }
  }, [aplicar]);

  enviarAcaoRef.current = (acao: ActionPayload) => {
    const envelope = {version: '1.0', action: acao};
    registrar('tela → agente', 'action', envelope);
    const legenda = (acao as {userMessage?: string}).userMessage ?? `Clique: ${acao.name}`;
    setFio(f => [...f, {tipo: 'fala', autor: 'voce', texto: legenda}]);
    executar(() => api.acao(sessaoRef.current, envelope));
  };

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
    setFio(f => [...f, {tipo: 'fala', autor: 'voce', texto: t}]);
    setTexto('');
    executar(() => api.mensagem(sessaoRef.current, t));
  };

  const etapa: Etapa = useMemo(() => {
    const ids = superficies.map(s => rotuloDa(s.id).etapa);
    if (ids.includes('explorar')) return 'explorar';
    if (ids.includes('carteira')) return 'carteira';
    return 'objetivo';
  }, [superficies]);
  const indiceEtapa = ETAPAS.findIndex(x => x.id === etapa);

  useEffect(() => { fimDoFio.current?.scrollIntoView({behavior: 'smooth', block: 'end'}); }, [fio, ocupado, assistente]);

  // No palco, a tela mais recente vem primeiro; o formulário, criado antes de todas, desce para o fim.
  const noPalco = superficies.slice().reverse();

  const cartao = (s: SurfaceModel<ReactCatalogComponent>) => {
    const r = rotuloDa(s.id);
    const estaAberta = aberta === s.id;
    return (
      <article key={s.id} className={estaAberta ? 'superficie aberta' : 'superficie recolhida'}>
        <button className="superficie-cabecalho" onClick={() => setAberta(estaAberta ? null : s.id)} aria-expanded={estaAberta}>
          <span className="superficie-titulo">{r.titulo}</span>
          {bastidores && <code>surfaceId: {s.id}</code>}
          <span className="superficie-acao">{estaAberta ? 'Recolher' : 'Abrir'}</span>
        </button>
        <div className="superficie-corpo" hidden={!estaAberta}><A2uiSurface surface={s} /></div>
      </article>
    );
  };

  return (
    <MarkdownContext.Provider value={renderMarkdown}>
      <header className="topo">
        <div className="marca">
          <img src={logo} alt="Inteli" />
          <span className="marca-divisor" />
          <div>
            <h1>Simulador de Carteiras</h1>
            <p>Monte uma carteira com o agente e entenda o risco antes de investir</p>
          </div>
        </div>
        <div className="topo-acoes">
          {bastidores && mercado && (
            <span className={mercado.modo_offline ? 'estado alerta' : 'estado ok'} title={mercado.descricao}>
              <i />{mercado.modo_offline ? 'LLM desligado (modo offline)' : `LLM: ${mercado.provedor}`}
            </span>
          )}
          <button className={assistente ? 'alternar ativo' : 'alternar'} onClick={() => setAssistente(a => !a)}
                  aria-pressed={assistente}>
            {assistente ? 'Ocultar assistente' : 'Conversar com o assistente'}
          </button>
          <button className={bastidores ? 'alternar ativo' : 'alternar'} onClick={() => setBastidores(b => !b)}
                  aria-pressed={bastidores}>
            {bastidores ? 'Ocultar bastidores' : 'Ver bastidores'}
          </button>
        </div>
      </header>

      <main className={`grade-principal${assistente ? ' com-assistente' : ''}${bastidores ? ' com-bastidores' : ''}`}>
        {assistente && (
          <aside className="painel-assistente" aria-label="Assistente">
            <div className="painel-assistente-topo">
              <span className="assistente-avatar" aria-hidden="true">A</span>
              <div><b>Assistente</b><small>Monta e explica a carteira com você</small></div>
            </div>
            <div className="fio" aria-live="polite">
              {fio.map((item, i) => item.tipo === 'fala' && (
                <div key={i} className={`fala ${item.autor}`}><p>{item.texto}</p></div>
              ))}
              {ocupado && <div className="carregando" role="status"><span /><span /><span /> Pensando</div>}
              <div ref={fimDoFio} />
            </div>
            <div className="chat-rodape">
              <div className="sugestoes">
                {SUGESTOES[etapa].map(x => (
                  <button key={x} onClick={() => enviarTexto(undefined, x)} disabled={ocupado}>{x}</button>
                ))}
              </div>
              <form onSubmit={enviarTexto} className="entrada">
                <input value={texto} onChange={e => setTexto(e.target.value)} disabled={ocupado}
                       placeholder={etapa === 'objetivo' ? 'Conte o que você quer investir' : 'Pergunte sobre a sua carteira'}
                       aria-label="Mensagem para o assistente" />
                <button disabled={ocupado || !texto.trim()}>Enviar</button>
              </form>
            </div>
          </aside>
        )}

        <section className="palco">
          <ol className="etapas" aria-label="Etapas">
            {ETAPAS.map((e, i) => (
              <li key={e.id} className={i < indiceEtapa ? 'feita' : i === indiceEtapa ? 'atual' : ''}>
                <span className="etapa-num">{i < indiceEtapa ? '' : i + 1}</span>
                <span><b>{e.titulo}</b><small>{e.descricao}</small></span>
              </li>
            ))}
          </ol>

          {superficies.length === 0 && <div className="vazio">Carregando o formulário…</div>}
          {noPalco.map(cartao)}

          <p className="rodape">Simulação educacional com dados históricos do acervo. Não é recomendação de investimento.</p>
        </section>

        {bastidores && (
          <aside className="bastidores" aria-label="Bastidores">
            <div className="bastidores-titulo">
              <h2>Bastidores</h2>
              <p>O que trafega entre o agente e a tela, passo a passo e quanto custa · sessão {sessao || '…'}
                {mercado && <> · {mercado.modo_offline ? 'LLM desligado' : `LLM via ${mercado.provedor}`}</>}</p>
            </div>
            <nav className="abas">
              <button className={aba === 'protocolo' ? 'ativa' : ''} onClick={() => setAba('protocolo')}>Protocolo A2UI</button>
              <button className={aba === 'passos' ? 'ativa' : ''} onClick={() => setAba('passos')}>Passo a passo</button>
              <button className={aba === 'custos' ? 'ativa' : ''} onClick={() => setAba('custos')}>Custos</button>
            </nav>
            <div className="painel-aba">
              {aba === 'protocolo' && (
                <ol className="log">
                  {registros.map(r => (
                    <li key={r.id} className={r.direcao === 'tela → agente' ? 'sobe' : r.direcao === 'erro' ? 'erro' : 'desce'}>
                      <details>
                        <summary><span className="direcao">{r.direcao}</span><code>{r.tipo}</code> {resumo(r.json)}</summary>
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
                  {custos && (
                    <div className="custos-total">
                      <div><span>Gasto</span><b>US$ {custos.total_usd.toFixed(5)}</b></div>
                      <div><span>Chamadas</span><b>{custos.chamadas}</b></div>
                      <div><span>Teto</span><b>US$ {custos.teto_usd.toFixed(2)}</b></div>
                    </div>
                  )}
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
            </div>
          </aside>
        )}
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
