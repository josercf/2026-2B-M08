// Camada fina de acesso ao backend. Nenhuma chave aqui: o navegador só fala com /api.

export type Passo = {quem: 'LLM' | 'Python' | 'A2UI'; etapa: string; detalhe: string; ms: number};
export type Chamada = {
  tarefa: string; modelo: string; tokens_entrada: number; tokens_saida: number;
  custo_usd: number; latencia_ms: number; cache: boolean; offline: boolean; tentativas: number; observacao: string;
};
export type RespostaAgente = {
  sessao: string; mensagens: Record<string, unknown>[]; fala: string;
  passos: Passo[]; chamadas_llm: Chamada[]; custo_usd: number;
};

async function post<T>(url: string, corpo: unknown): Promise<T> {
  const r = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(corpo)});
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

export const api = {
  iniciar: (sessao?: string) => post<RespostaAgente>('/api/agente/iniciar', {sessao}),
  mensagem: (sessao: string, texto: string) => post<RespostaAgente>('/api/agente/mensagem', {sessao, texto}),
  acao: (sessao: string, mensagem: unknown) => post<RespostaAgente>('/api/agente/acao', {sessao, mensagem}),
  mercado: () => fetch('/api/mercado/ativos').then(r => r.json()),
  custos: () => fetch('/api/llm/custos').then(r => r.json()),
  precos: () => fetch('/api/llm/precos').then(r => r.json()),
};
