/**
 * Catálogo de componentes que o agente PODE usar.
 *
 * Conceito-chave do A2UI: o agente não manda código, manda JSON dizendo
 * "ponha um BarrasPesos aqui, ligado ao dado /carteira/barras_pesos".
 * Só o que está registrado aqui pode aparecer na tela. É o guarda-corpo.
 *
 * Partimos do catálogo básico oficial (Text, Row, Column, Card, Button,
 * ChoicePicker, Slider, TextField...) e acrescentamos dois componentes nossos.
 */
import {z} from 'zod';
import {createComponentImplementation} from '@a2ui/react';
import {CommonSchemas} from '@a2ui/web_core/v1_0';
import {basicCatalog} from '@a2ui/web_core/catalogs/basic/v1';

export const ID_CATALOGO = 'https://inteli.edu.br/admtech/m08/catalogo/v1';

type Ponto = {vol: number; ret: number};
type Destaque = Ponto & {rotulo: string; perfil: string};
type Barra = {rotulo: string; valor: number};

const pct = (x: number, casas = 1) => `${(x * 100).toFixed(casas).replace('.', ',')}%`;

// ---------------------------------------------------------------- 1. FronteiraEficiente

const FronteiraApi = {
  name: 'FronteiraEficiente',
  schema: z.object({
    titulo: CommonSchemas.DynamicString.optional(),
    fronteira: CommonSchemas.DynamicValue.optional(),
    nuvem: CommonSchemas.DynamicValue.optional(),
    destaques: CommonSchemas.DynamicValue.optional(),
    selecionada: CommonSchemas.DynamicString.optional(),
  }),
};

// Cores só por token da marca (assets/css/inteli-brand.css).
const CORES: Record<string, string> = {
  conservador: 'var(--inteli-verde)', moderado: 'var(--seg-primaria)', arrojado: 'var(--inteli-coral)',
};
// deslocamento do rótulo de cada ponto, para não encavalar
const DESLOC: Record<string, [number, number, 'start' | 'end']> = {
  conservador: [10, 16, 'start'], moderado: [-10, -10, 'end'], arrojado: [10, -10, 'start'],
};

export const FronteiraEficiente = createComponentImplementation(FronteiraApi, ({props}) => {
  const fronteira = (props.fronteira as Ponto[] | undefined) ?? [];
  const nuvem = (props.nuvem as Ponto[] | undefined) ?? [];
  const destaques = (props.destaques as Destaque[] | undefined) ?? [];
  const todos = [...fronteira, ...nuvem, ...destaques];
  if (!todos.length) return <div className="grafico vazio">Sem dados para o gráfico</div>;

  const L = 520, A = 340, m = {e: 52, d: 16, t: 30, b: 40};
  const vMin = Math.min(...todos.map(p => p.vol)), vMax = Math.max(...todos.map(p => p.vol));
  const rMin = Math.min(...todos.map(p => p.ret)), rMax = Math.max(...todos.map(p => p.ret));
  const x = (v: number) => m.e + ((v - vMin) / (vMax - vMin || 1)) * (L - m.e - m.d);
  const y = (r: number) => A - m.b - ((r - rMin) / (rMax - rMin || 1)) * (A - m.t - m.b);
  const ticks = (a: number, b: number) => [0, 0.25, 0.5, 0.75, 1].map(f => a + f * (b - a));
  const caminho = fronteira.map((p, i) => `${i ? 'L' : 'M'}${x(p.vol).toFixed(1)},${y(p.ret).toFixed(1)}`).join(' ');

  return (
    <figure className="grafico">
      {props.titulo && <figcaption>{props.titulo}</figcaption>}
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label="Fronteira eficiente: risco no eixo x, retorno no eixo y">
        {ticks(rMin, rMax).map(r => (
          <g key={`r${r}`}>
            <line x1={m.e} x2={L - m.d} y1={y(r)} y2={y(r)} className="grade" />
            <text x={m.e - 6} y={y(r) + 4} textAnchor="end" className="eixo">{pct(r, 0)}</text>
          </g>
        ))}
        {ticks(vMin, vMax).map(v => (
          <text key={`v${v}`} x={x(v)} y={A - m.b + 16} textAnchor="middle" className="eixo">{pct(v, 0)}</text>
        ))}
        <text x={(L + m.e) / 2} y={A - 6} textAnchor="middle" className="eixo-titulo">Volatilidade (risco) anual</text>
        <text x={14} y={(A - m.b) / 2} textAnchor="middle" className="eixo-titulo" transform={`rotate(-90 14 ${(A - m.b) / 2})`}>Retorno anual</text>
        {nuvem.map((p, i) => <circle key={i} cx={x(p.vol)} cy={y(p.ret)} r={1.6} className="nuvem" />)}
        <path d={caminho} className="fronteira" />
        {destaques.map(d => {
          const sel = d.perfil === props.selecionada;
          return (
            <g key={d.perfil}>
              <circle cx={x(d.vol)} cy={y(d.ret)} r={sel ? 8 : 5} className="destaque"
                style={{fill: CORES[d.perfil] ?? 'var(--seg-texto)'}} />
              <text x={x(d.vol) + (DESLOC[d.perfil]?.[0] ?? 10)} y={y(d.ret) + (DESLOC[d.perfil]?.[1] ?? -8)}
                textAnchor={DESLOC[d.perfil]?.[2] ?? 'start'} className={sel ? 'rotulo sel' : 'rotulo'}>{d.rotulo}</text>
            </g>
          );
        })}
      </svg>
      <div className="legenda">
        <span><i className="l-nuvem" /> carteiras aleatórias (Monte Carlo)</span>
        <span><i className="l-fronteira" /> fronteira eficiente</span>
        <span>arrojada: aceita peso maior por ativo</span>
      </div>
    </figure>
  );
});

// ---------------------------------------------------------------- 2. BarrasPesos

const BarrasApi = {
  name: 'BarrasPesos',
  schema: z.object({
    titulo: CommonSchemas.DynamicString.optional(),
    itens: CommonSchemas.DynamicValue,
  }),
};

export const BarrasPesos = createComponentImplementation(BarrasApi, ({props}) => {
  const itens = Array.isArray(props.itens) ? (props.itens as Barra[]) : [];
  const maior = Math.max(...itens.map(i => Math.abs(i.valor)), 0.0001);
  const temNegativo = itens.some(i => i.valor < 0);
  return (
    <figure className="barras">
      {props.titulo && <figcaption>{props.titulo}</figcaption>}
      {itens.map(i => {
        const largura = (Math.abs(i.valor) / maior) * (temNegativo ? 50 : 100);
        const inicio = temNegativo ? (i.valor < 0 ? 50 - largura : 50) : 0;
        return (
          <div className="barra" key={i.rotulo}>
            <span className="barra-rotulo">{i.rotulo}</span>
            <span className="barra-trilho">
              <span className={i.valor < 0 ? 'barra-valor neg' : 'barra-valor'} style={{left: `${inicio}%`, width: `${largura}%`}} />
            </span>
            <span className="barra-num">{pct(i.valor)}</span>
          </div>
        );
      })}
    </figure>
  );
});

// ---------------------------------------------------------------- catálogo final

// Catálogo básico + os nossos, sob um id próprio (o mesmo que o backend usa em createSurface).
export const catalogo = basicCatalog.copyWith({
  catalogId: ID_CATALOGO,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  components: [...basicCatalog.components.values(), FronteiraEficiente, BarrasPesos] as any,
});
