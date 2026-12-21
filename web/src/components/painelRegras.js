/**
 * Vocabulário das regras do painel por time — o MESMO para o diálogo de
 * personalização, os chips da barra e a montagem da URL. Se cada um tivesse a
 * sua lista, um dia o chip diria uma coisa e a consulta faria outra.
 *
 * `url` é a chave curta da querystring (é o que o servidor lê em
 * `configEfetiva`); `chave` é o nome no objeto de regras do time.
 */

export const SENTIDO_MATRIX = [
  { id: 'receptivo', label: 'Receptivos', chip: 'só receptivos' },
  { id: 'ativo', label: 'Ativos', chip: 'só ativos' },
  { id: 'todos', label: 'Todos', chip: 'receptivos e ativos' },
];

export const EIXO_MATRIX = [
  { id: 'entrada', label: 'Chegada do cliente', chip: 'pela chegada' },
  { id: 'atendimento', label: 'Início do atendimento', chip: 'pelo início do atendimento' },
];

export const SENTIDO_NATIVE = [
  { id: 'recebida', label: 'Recebidas', chip: 'só recebidas' },
  { id: 'efetuada', label: 'Efetuadas', chip: 'só efetuadas' },
  { id: 'todos', label: 'Todas', chip: 'recebidas e efetuadas' },
];

export const ESTATISTICA = [
  { id: 'media', label: 'Média', chip: 'TME/TMA em média' },
  { id: 'mediana', label: 'Mediana', chip: 'TME/TMA em mediana' },
];

export const REGRAS_MATRIX = [
  {
    chave: 'primeiroSegmento', url: 'mPrimeiro', chip: '1 por protocolo',
    rotulo: 'Contar cada protocolo uma vez',
    dica: 'Só o primeiro atendimento do protocolo nos serviços do time. Transferência entre serviços do mesmo time não conta de novo.',
  },
  {
    chave: 'excluirIniciadoAtivo', url: 'mIniciadoAtivo', chip: 'sem iniciados por ativo',
    rotulo: 'Remover protocolos iniciados por contato ativo',
    dica: 'Se o time chamou o cliente antes (ativo), a resposta dele não conta como receptivo.',
  },
  {
    chave: 'excluirTransferidos', url: 'mTransf', chip: 'sem transferidos',
    rotulo: 'Remover atendimentos transferidos',
    dica: 'Descarta o atendimento que terminou transferido para outro serviço ou atendente.',
  },
  {
    chave: 'somenteFinalizados', url: 'mFinal', chip: 'só finalizados',
    rotulo: 'Só atendimentos finalizados',
    dica: 'Atendimento ainda aberto entra quando for finalizado.',
  },
];

export const REGRAS_NATIVE = [
  {
    chave: 'excluirTransferidas', url: 'nTransf', chip: 'sem transferidas',
    rotulo: 'Remover ligações transferidas',
    dica: 'Desconexão "Transferida".',
  },
  {
    chave: 'excluirPerdidas', url: 'nPerdidas', chip: 'sem perdidas',
    rotulo: 'Remover ligações perdidas',
    dica: 'Desistência, timeout e sem agentes. O cartão de Perdidas continua mostrando quantas foram.',
  },
  {
    chave: 'excluirSemAgente', url: 'nSemAgente', chip: 'sem linha sem agente',
    rotulo: 'Remover linhas sem agente',
    dica: 'Quase sempre é a própria ligação perdida, que aparece como "(sem agente)" no ranking.',
  },
];

/** Todas as chaves de URL que personalizam o painel (o resto é time/período/telão). */
export const CHAVES_URL = [
  'servico', 'fila', 'mSentido', 'mEixo', 'nSentido', 'estat',
  ...REGRAS_MATRIX.map((r) => r.url), ...REGRAS_NATIVE.map((r) => r.url),
];

const rotuloDe = (lista, id) => lista.find((o) => o.id === id);
const mesmoConjunto = (a = [], b = []) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Chips das regras em vigor, na ordem de leitura. `pers` marca o que a pessoa
 * trocou em relação ao padrão do time — no telão, isso é o que explica por que o
 * número não bate com o da mesa ao lado.
 */
export function chipsDasRegras(efetivo, padrao, { matrix = true, native = true } = {}) {
  const r = efetivo.regras;
  const p = padrao.regras;
  const chips = [];
  if (matrix) {
    chips.push({ grupo: 'MatrixGO', texto: rotuloDe(SENTIDO_MATRIX, r.matrix.sentido)?.chip, pers: r.matrix.sentido !== p.matrix.sentido });
    for (const regra of REGRAS_MATRIX) {
      if (regra.chave === 'excluirIniciadoAtivo' && r.matrix.sentido === 'ativo') continue;
      if (r.matrix[regra.chave]) chips.push({ grupo: 'MatrixGO', texto: regra.chip, pers: !p.matrix[regra.chave] });
      else if (p.matrix[regra.chave]) chips.push({ grupo: 'MatrixGO', texto: `sem a regra "${regra.chip}"`, pers: true });
    }
    chips.push({ grupo: 'MatrixGO', texto: rotuloDe(EIXO_MATRIX, r.matrix.eixo)?.chip, pers: r.matrix.eixo !== p.matrix.eixo });
    if (!mesmoConjunto(efetivo.servicos, padrao.servicos)) {
      chips.push({ grupo: 'MatrixGO', texto: `${efetivo.servicos.length} serviço(s) escolhidos`, pers: true });
    }
  }
  if (native) {
    chips.push({ grupo: 'Native', texto: rotuloDe(SENTIDO_NATIVE, r.native.sentido)?.chip, pers: r.native.sentido !== p.native.sentido });
    for (const regra of REGRAS_NATIVE) {
      if (r.native[regra.chave]) chips.push({ grupo: 'Native', texto: regra.chip, pers: !p.native[regra.chave] });
      else if (p.native[regra.chave]) chips.push({ grupo: 'Native', texto: `sem a regra "${regra.chip}"`, pers: true });
    }
    if (!mesmoConjunto(efetivo.filas, padrao.filas)) {
      chips.push({ grupo: 'Native', texto: `${efetivo.filas.length} fila(s) escolhidas`, pers: true });
    }
  }
  // canal que o time tem e a pessoa tirou: sem este chip a faixa some do telão
  // sem explicação, e parece que o canal parou
  if (!matrix && padrao.servicos.length) chips.push({ grupo: 'MatrixGO', texto: 'fora do painel', pers: true });
  if (!native && padrao.filas.length) chips.push({ grupo: 'Native', texto: 'fora do painel', pers: true });
  chips.push({ grupo: 'Tempos', texto: rotuloDe(ESTATISTICA, r.estatistica)?.chip, pers: r.estatistica !== p.estatistica });
  return chips.filter((c) => c.texto);
}

/**
 * Rascunho do diálogo -> mudanças na URL, só com o que difere do padrão do
 * time (`null` apaga a chave). Assim o link não carrega ruído, e quando o admin
 * muda o padrão, quem não personalizou aquela regra acompanha a mudança.
 */
export function mudancasDeUrl(rascunho, padrao) {
  const bool = (v) => (v ? '1' : '0');
  const m = {};
  m.servico = mesmoConjunto(rascunho.servicos, padrao.servicos) ? null : (rascunho.servicos.length ? rascunho.servicos : '-');
  m.fila = mesmoConjunto(rascunho.filas, padrao.filas) ? null : (rascunho.filas.length ? rascunho.filas : '-');
  m.mSentido = rascunho.regras.matrix.sentido !== padrao.regras.matrix.sentido ? rascunho.regras.matrix.sentido : null;
  m.mEixo = rascunho.regras.matrix.eixo !== padrao.regras.matrix.eixo ? rascunho.regras.matrix.eixo : null;
  m.nSentido = rascunho.regras.native.sentido !== padrao.regras.native.sentido ? rascunho.regras.native.sentido : null;
  m.estat = rascunho.regras.estatistica !== padrao.regras.estatistica ? rascunho.regras.estatistica : null;
  for (const r of REGRAS_MATRIX) {
    const v = rascunho.regras.matrix[r.chave];
    m[r.url] = v !== padrao.regras.matrix[r.chave] ? bool(v) : null;
  }
  for (const r of REGRAS_NATIVE) {
    const v = rascunho.regras.native[r.chave];
    m[r.url] = v !== padrao.regras.native[r.chave] ? bool(v) : null;
  }
  return m;
}
