/**
 * Cadastro dos TIMES do painel de atendimento (a tela de telão).
 *
 * Um time é: quais serviços do MatrixGO e quais filas do Native são dele, as
 * regras que dizem o que conta como atendimento, e metas opcionais de TME/TMA.
 * O admin define o padrão de cada time; qualquer pessoa pode, na própria tela,
 * trocar filas e regras para si (isso vai na URL e não toca neste arquivo).
 *
 * Mora num JSON ao lado do `params.json`, no volume `/app/data`: é configuração,
 * não dado de atendimento, e precisa sobreviver à troca do container. Time
 * removido pela tela é ARQUIVADO (`arquivado: true`), não apagado — dá para
 * voltar sem reconstruir filas à mão.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const arquivo = () => {
  if (process.env.PAINEL_TIMES_PATH) return path.resolve(process.env.PAINEL_TIMES_PATH);
  if (process.env.PARAMS_PATH) return path.join(path.dirname(path.resolve(process.env.PARAMS_PATH)), 'painel-times.json');
  return path.resolve(__dirname, '../../data/painel-times.json');
};

/**
 * Regras de indicador. O padrão reproduz o painel do Grafana
 * `integrating_communication_channels_vendas`, que é o que o time de vendas já
 * olha hoje — assim o número novo bate com o antigo no primeiro dia.
 *
 * MatrixGO
 *  - sentido               receptivo | ativo | todos
 *  - primeiroSegmento      conta cada protocolo uma vez (o primeiro atendimento
 *                          dele nos serviços do time); transferência entre
 *                          serviços do mesmo time não duplica
 *  - excluirIniciadoAtivo  descarta o protocolo que começou com contato ATIVO do
 *                          time antes do atendimento receptivo
 *  - excluirTransferidos   descarta o segmento que terminou transferido (status 6)
 *  - somenteFinalizados    só segmento com data de finalização
 *  - eixo                  entrada (chegada do cliente, como no Grafana) ou
 *                          atendimento (como as telas do GERAL)
 * Native
 *  - sentido               recebida | efetuada | todos
 *  - excluirTransferidas   desconexão "Transferida"
 *  - excluirPerdidas       ligação perdida (desistiu, timeout, sem agentes)
 *  - excluirSemAgente      linha sem agente (quase sempre é a perdida)
 * Comum
 *  - estatistica           media | mediana, para TME e TMA
 */
export const REGRAS_PADRAO = Object.freeze({
  matrix: Object.freeze({
    sentido: 'receptivo',
    primeiroSegmento: true,
    excluirIniciadoAtivo: true,
    excluirTransferidos: false,
    somenteFinalizados: true,
    eixo: 'entrada',
  }),
  native: Object.freeze({
    sentido: 'todos',
    excluirTransferidas: false,
    excluirPerdidas: false,
    excluirSemAgente: false,
  }),
  estatistica: 'media',
});

const OPCOES = {
  'matrix.sentido': ['receptivo', 'ativo', 'todos'],
  'matrix.eixo': ['entrada', 'atendimento'],
  'native.sentido': ['recebida', 'efetuada', 'todos'],
  estatistica: ['media', 'mediana'],
};

/**
 * Times de partida, gravados na primeira leitura. Vendas é o painel do Grafana;
 * os três de Backoffice saíram de quem atende cada serviço e fila nos últimos 30
 * dias (21/12/2026) — é um ponto de partida para o admin corrigir pela tela.
 */
const SEMENTE = [
  {
    id: 'vendas',
    nome: 'Vendas Receptivo',
    descricao: 'Mesmo recorte do painel do Grafana integrating_communication_channels_vendas',
    matrix: { servicos: ['17295-SEBRATEL COMERCIAL VENDAS RECEPTIVAS'] },
    native: { filas: ['FILA_ATD_VENDAS'] },
  },
  {
    id: 'backoffice-vendas-interna',
    nome: 'Backoffice Vendas Interna',
    descricao: 'Backoffice das vendas internas',
    matrix: { servicos: ['BACKOFFICE VENDAS INTERNA', 'BACKOFFICE INTERNO'] },
    native: { filas: ['FILA_ATD_BACKOFFICE_VENDAS_INTERNA', 'FILA_ATD_BACKOFFICE_INTERNO'] },
  },
  {
    id: 'backoffice-vendas-externa',
    nome: 'Backoffice Vendas Externa',
    descricao: 'Backoffice das vendas externas',
    matrix: { servicos: ['BACKOFFICE  VENDAS EXTERNA', 'BACKOFFICE EXTERNO ( TROCA DE ENDEREÇO )'] },
    native: { filas: ['FILA_ATD_BACKOFFICE_VENDAS_EXTERNA'] },
  },
  {
    id: 'backoffice-troca-endereco',
    nome: 'Backoffice Troca de Endereço',
    descricao: 'Troca de endereço',
    matrix: { servicos: ['BACKOFFICE TROCA DE ENDEREÇO'] },
    native: { filas: ['FILA_ATD_BACKOFFICE_TROCA_DE_ENDEREÇO'] },
  },
];

const bool = (v, padrao) => {
  if (v === undefined || v === null || v === '') return padrao;
  if (typeof v === 'boolean') return v;
  return ['1', 'true', 'sim', 'on'].includes(String(v).toLowerCase());
};

const opcao = (chave, v, padrao) => (OPCOES[chave].includes(v) ? v : padrao);

const listaTexto = (v) => {
  const arr = Array.isArray(v) ? v : v ? String(v).split(',') : [];
  // o nome do serviço tem espaço duplo de verdade ("BACKOFFICE  VENDAS EXTERNA"):
  // aparar só as pontas, nunca normalizar o meio
  return [...new Set(arr.map((s) => String(s).trim()).filter(Boolean))];
};

/** Completa e valida um objeto de regras (o que faltar vem de `base`). */
export function normalizarRegras(regras = {}, base = REGRAS_PADRAO) {
  const m = regras.matrix || {};
  const n = regras.native || {};
  return {
    matrix: {
      sentido: opcao('matrix.sentido', m.sentido, base.matrix.sentido),
      primeiroSegmento: bool(m.primeiroSegmento, base.matrix.primeiroSegmento),
      excluirIniciadoAtivo: bool(m.excluirIniciadoAtivo, base.matrix.excluirIniciadoAtivo),
      excluirTransferidos: bool(m.excluirTransferidos, base.matrix.excluirTransferidos),
      somenteFinalizados: bool(m.somenteFinalizados, base.matrix.somenteFinalizados),
      eixo: opcao('matrix.eixo', m.eixo, base.matrix.eixo),
    },
    native: {
      sentido: opcao('native.sentido', n.sentido, base.native.sentido),
      excluirTransferidas: bool(n.excluirTransferidas, base.native.excluirTransferidas),
      excluirPerdidas: bool(n.excluirPerdidas, base.native.excluirPerdidas),
      excluirSemAgente: bool(n.excluirSemAgente, base.native.excluirSemAgente),
    },
    estatistica: opcao('estatistica', regras.estatistica, base.estatistica),
  };
}

const segundos = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

function normalizarTime(t) {
  return {
    id: t.id,
    nome: String(t.nome || '').trim(),
    descricao: String(t.descricao || '').trim(),
    matrix: { servicos: listaTexto(t.matrix?.servicos) },
    native: { filas: listaTexto(t.native?.filas) },
    regras: normalizarRegras(t.regras || {}),
    // metas em segundos; vazias = o cartão fica neutro, sem cor de estado
    metas: { tmeSeg: segundos(t.metas?.tmeSeg), tmaSeg: segundos(t.metas?.tmaSeg) },
    ordem: Number.isFinite(Number(t.ordem)) ? Number(t.ordem) : 999,
    arquivado: !!t.arquivado,
    atualizadoEm: t.atualizadoEm || null,
    atualizadoPor: t.atualizadoPor || null,
  };
}

function ler() {
  const p = arquivo();
  try {
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, 'utf8').trim();
      const dados = raw ? JSON.parse(raw) : {};
      if (Array.isArray(dados.times)) return dados.times.map(normalizarTime);
    }
  } catch (err) {
    // arquivo corrompido não pode derrubar o telão: segue com a semente, sem gravar
    // por cima (quem consertar o JSON não perde o que estava lá)
    console.warn(`[painel] não foi possível ler ${p}: ${err.message} — usando os times de partida`);
    return SEMENTE.map((t, i) => normalizarTime({ ...t, ordem: i }));
  }
  const semente = SEMENTE.map((t, i) => normalizarTime({ ...t, ordem: i }));
  gravar(semente);
  return semente;
}

function gravar(times) {
  const p = arquivo();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify({ times }, null, 2)}\n`, 'utf8');
}

const ordenar = (times) => [...times].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));

/** Times em uso (sem os arquivados, a menos que se peça). */
export function listarTimes({ comArquivados = false } = {}) {
  return ordenar(ler().filter((t) => comArquivados || !t.arquivado));
}

export function timePorId(id) {
  return ler().find((t) => t.id === id && !t.arquivado) || null;
}

const slug = (texto) => String(texto || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  .slice(0, 48);

function validar(t) {
  if (!t.nome) throw new Error('Dê um nome ao time.');
  if (t.nome.length > 60) throw new Error('O nome do time passa de 60 caracteres.');
  if (!t.matrix.servicos.length && !t.native.filas.length) {
    throw new Error('Escolha ao menos um serviço do MatrixGO ou uma fila do Native.');
  }
}

/** Cria (sem `id`) ou atualiza um time. Devolve o time gravado. */
export function salvarTime(entrada, porQuem) {
  const times = ler();
  const agora = new Date().toISOString();
  const quem = String(porQuem || '').toLowerCase();

  if (entrada.id) {
    const i = times.findIndex((t) => t.id === entrada.id);
    if (i < 0) {
      const e = new Error(`Time desconhecido: ${entrada.id}.`);
      e.status = 404;
      throw e;
    }
    const atual = times[i];
    const novo = normalizarTime({
      ...atual,
      ...entrada,
      matrix: entrada.matrix ?? atual.matrix,
      native: entrada.native ?? atual.native,
      regras: entrada.regras ? normalizarRegras(entrada.regras, atual.regras) : atual.regras,
      metas: entrada.metas ?? atual.metas,
      id: atual.id,
      atualizadoEm: agora,
      atualizadoPor: quem,
    });
    validar(novo);
    times[i] = novo;
    gravar(times);
    return novo;
  }

  const base = slug(entrada.nome) || 'time';
  let id = base;
  for (let n = 2; times.some((t) => t.id === id); n += 1) id = `${base}-${n}`;
  const novo = normalizarTime({
    ...entrada,
    id,
    ordem: Math.max(-1, ...times.map((t) => t.ordem)) + 1,
    arquivado: false,
    atualizadoEm: agora,
    atualizadoPor: quem,
  });
  validar(novo);
  gravar([...times, novo]);
  return novo;
}

/** Arquiva (não apaga): o time some da tela e pode ser restaurado. */
export function arquivarTime(id, porQuem, arquivado = true) {
  const times = ler();
  const i = times.findIndex((t) => t.id === id);
  if (i < 0) {
    const e = new Error(`Time desconhecido: ${id}.`);
    e.status = 404;
    throw e;
  }
  times[i] = { ...times[i], arquivado, atualizadoEm: new Date().toISOString(), atualizadoPor: String(porQuem || '').toLowerCase() };
  gravar(times);
  return times[i];
}
