/**
 * Painel de atendimento por TIME — a tela de telão.
 *
 * Nasceu do painel do Grafana `integrating_communication_channels_vendas`
 * (pasta DEV&INTEL), que mostrava a fila de vendas no MatrixGO e no Native. Aqui
 * o recorte deixou de ser fixo no SQL: o time diz quais serviços e filas são
 * dele, e as REGRAS dizem o que conta como atendimento (ver `painelTimes.js`).
 *
 * Diferença deliberada em relação ao Grafana: lá cada painel tinha o seu recorte
 * (a contagem exigia finalização, o TME não, o TMA nem deduplicava protocolo).
 * Aqui contagem, TME, TMA, ranking e série saem do MESMO conjunto de linhas —
 * senão o telão mostra três números que não conversam entre si.
 *
 * As linhas vêm cruas do banco e a agregação é feita aqui: o volume de um time
 * num período de telão (até 31 dias) é de milhares de linhas, e assim média e
 * mediana saem do mesmo código, sem `percentile_cont` (que no MariaDB não aceita
 * janela nomeada e já custou retrabalho neste projeto).
 */
import { query } from '../db/maria.js';
import { ErroDePedido, data } from '../core/pedido.js';
import { REGRAS_PADRAO, normalizarRegras, timePorId } from './painelTimes.js';

const MATRIX = 'API_WebDeveloper.db_matrix';
const NATIVE = 'API_WebDeveloper.db_native';

/** Telão é operação, não análise: a janela longa fica nas telas do GERAL. */
export const MAX_DIAS_PAINEL = 31;

const dois = (n) => String(n).padStart(2, '0');
const isoDia = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const isoHora = (d) => `${isoDia(d)} ${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}`;
const maisDias = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Sem datas na URL, o painel abre no DIA DE HOJE — é o que o telão mostra. */
export function periodoPainel(req) {
  const hoje = new Date();
  const ate = data(req.query.ate, 'final') || new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const de = data(req.query.de, 'inicial') || ate;
  if (de > ate) throw new ErroDePedido('A data inicial do período é posterior à data final.');
  const dias = Math.round((ate - de) / 864e5) + 1;
  if (dias > MAX_DIAS_PAINEL) {
    throw new ErroDePedido(
      `O painel de atendimento mostra até ${MAX_DIAS_PAINEL} dias e o período pedido tem ${dias}. `
      + 'Para janelas longas, use as telas Geral · Matrix e Geral · Native.',
    );
  }
  return { de, ateExclusivo: maisDias(ate, 1), dias, deIso: isoDia(de), ateIso: isoDia(ate) };
}

const listaDe = (v) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map((s) => s.trim()).filter(Boolean);

/**
 * Regras e filas que valem para ESTE pedido: o padrão do time, com o que a
 * pessoa trocou na tela por cima. As chaves curtas são as da URL — o link do
 * telão carrega a personalização inteira.
 */
export function configEfetiva(time, q) {
  const r = time.regras || REGRAS_PADRAO;
  const sobre = normalizarRegras({
    matrix: {
      sentido: q.mSentido,
      primeiroSegmento: q.mPrimeiro,
      excluirIniciadoAtivo: q.mIniciadoAtivo,
      excluirTransferidos: q.mTransf,
      somenteFinalizados: q.mFinal,
      eixo: q.mEixo,
    },
    native: {
      sentido: q.nSentido,
      excluirTransferidas: q.nTransf,
      excluirPerdidas: q.nPerdidas,
      excluirSemAgente: q.nSemAgente,
    },
    estatistica: q.estat,
  }, r);

  // `servico=-` / `fila=-` desligam a plataforma de propósito (lista vazia
  // explícita), diferente de não mandar nada, que mantém a do time
  const servicos = q.servico === '-' ? [] : listaDe(q.servico);
  const filas = q.fila === '-' ? [] : listaDe(q.fila);
  return {
    servicos: q.servico !== undefined && q.servico !== '' ? servicos : time.matrix.servicos,
    filas: q.fila !== undefined && q.fila !== '' ? filas : time.native.filas,
    regras: sobre,
  };
}

/* ------------------------------------------------------------ agregação */

function mediana(valores) {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

const media = (valores) => (valores.length ? valores.reduce((s, x) => s + x, 0) / valores.length : null);

/** Tempo válido: número, não negativo (relógio torto da plataforma vira null). */
const tempo = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v));

function resumo(linhas, estatistica) {
  const f = estatistica === 'mediana' ? mediana : media;
  const tmes = linhas.map((l) => l.tme).filter((x) => x !== null);
  const tmas = linhas.map((l) => l.tma).filter((x) => x !== null);
  const r = (x) => (x === null ? null : Math.round(x));
  return { atendimentos: linhas.length, tmeSeg: r(f(tmes)), tmaSeg: r(f(tmas)) };
}

const SEM_AGENTE = '(sem agente)';
const nomeAgente = (v) => {
  const s = String(v ?? '').trim();
  return !s || s.toLowerCase() === 'null' ? SEM_AGENTE : s;
};

/**
 * Nome curto para o telão. As plataformas gravam "Ana Pires - Vendas Interno" ou
 * "Backoffice - Victória da Fontoura" (a ordem varia), e o setor repetido em toda
 * linha come a largura das colunas de TME/TMA. Setor = pedaço que aparece em
 * pelo menos 2 nomes e em 30% deles; o que sobra é a pessoa. Se dois nomes
 * curtos colidirem (a mesma pessoa em dois setores), os dois ficam inteiros.
 */
export function nomesCurtos(nomes) {
  const partes = (n) => [...new Set(n.split(' - ').map((p) => p.trim()).filter(Boolean))];
  const freq = new Map();
  for (const n of nomes) for (const p of partes(n)) freq.set(p.toLowerCase(), (freq.get(p.toLowerCase()) || 0) + 1);
  const corte = Math.max(2, nomes.length * 0.3);
  const curto = new Map(nomes.map((n) => {
    const resto = partes(n).filter((p) => (freq.get(p.toLowerCase()) || 0) < corte);
    return [n, resto.length ? resto.join(' - ') : n];
  }));
  const vistos = new Map();
  for (const c of curto.values()) vistos.set(c, (vistos.get(c) || 0) + 1);
  for (const [n, c] of curto) if (vistos.get(c) > 1) curto.set(n, n);
  return curto;
}

function ranking(linhas, estatistica) {
  const grupos = new Map();
  for (const l of linhas) {
    const k = nomeAgente(l.agente);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }
  const curtos = nomesCurtos([...grupos.keys()].filter((n) => n !== SEM_AGENTE));
  return [...grupos.entries()]
    .map(([agente, ls]) => ({ agente: curtos.get(agente) || agente, agenteCompleto: agente, ...resumo(ls, estatistica) }))
    .sort((a, b) => b.atendimentos - a.atendimentos || a.agente.localeCompare(b.agente, 'pt-BR'));
}

/**
 * Série por HORA quando o período é um dia (a leitura do telão), por DIA quando
 * é mais. Os buracos entre a primeira e a última marca entram com zero: hora sem
 * atendimento é informação, e pular a hora faria o eixo mentir.
 */
function serie(linhas, estatistica, periodo) {
  const porHora = periodo.dias === 1;
  const chave = (t) => (porHora ? t.slice(11, 13) : t.slice(0, 10));
  const grupos = new Map();
  for (const l of linhas) {
    const k = chave(l.t);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(l);
  }

  const chaves = [];
  if (porHora) {
    const horas = [...grupos.keys()].map(Number);
    const agora = new Date();
    const ehHoje = periodo.deIso === isoDia(agora);
    // o dia útil começa às 7h; se houver dado antes, ele manda
    const ini = Math.min(7, ...horas);
    const fim = Math.max(ehHoje ? agora.getHours() : 19, ...horas);
    for (let h = ini; h <= fim; h += 1) chaves.push(dois(h));
  } else {
    for (let d = periodo.de; d < periodo.ateExclusivo; d = maisDias(d, 1)) chaves.push(isoDia(d));
  }

  return chaves.map((k) => {
    const r = resumo(grupos.get(k) || [], estatistica);
    return {
      periodo: k,
      label: porHora ? `${k}h` : `${k.slice(8, 10)}/${k.slice(5, 7)}`,
      ...r,
    };
  });
}

/* ------------------------------------------------------------- MatrixGO */

const AR = "CASE ativo_receptivo WHEN '1' THEN 'Receptivo' WHEN '0' THEN 'Ativo' ELSE ativo_receptivo END";

/**
 * Segmentos do MatrixGO que contam, com as regras aplicadas no SQL.
 *
 * O "primeiro segmento" e o "iniciado por ativo" olham o HISTÓRICO INTEIRO do
 * protocolo, como o Grafana. Protocolo do MatrixGO vive dias, às vezes meses
 * (achado em 21/12/2026: um aberto em 30/05 recebeu segmento novo no dia); com
 * uma janela de 2 dias o segmento de hoje passava por "primeiro" e o painel
 * contava 4 atendimentos a mais que o Grafana. Por isso `seg` traz todos os
 * segmentos dos protocolos que tiveram movimento perto do período.
 *
 * As datas são VARCHAR 'AAAA-MM-DD HH:MM:SS', em que comparar como texto é
 * comparar no tempo.
 */
async function linhasMatrix(servicos, regras, periodo) {
  const r = regras.matrix;
  const eixo = r.eixo === 'atendimento' ? 'data_atendimento' : 'data_entrada';
  const ph = servicos.map(() => '?').join(',');
  const leituraDe = isoHora(maisDias(periodo.de, -2));
  const leituraAte = isoHora(maisDias(periodo.ateExclusivo, 1));
  const de = isoHora(periodo.de);
  const ate = isoHora(periodo.ateExclusivo);

  const filtrosSegmento = [];
  if (r.sentido === 'receptivo') filtrosSegmento.push("ar = 'Receptivo'");
  if (r.sentido === 'ativo') filtrosSegmento.push("ar = 'Ativo'");
  if (r.excluirTransferidos) filtrosSegmento.push('(status IS NULL OR status <> 6)');

  // A finalização é conferida DEPOIS de escolher o primeiro segmento (como no
  // Grafana): protocolo cujo primeiro atendimento ainda está aberto não conta
  // agora e entra quando fechar — em vez de o segundo segmento contar no lugar.

  // "começou ativo" só faz sentido quando se está contando o receptivo
  const usaIniciadoAtivo = r.excluirIniciadoAtivo && r.sentido !== 'ativo';

  const sql = `
    WITH seg AS (
      SELECT protocolo, atendente, status, data_entrada, data_atendimento, data_finalizacao,
             data_primeira_mensagem_agente, ${AR} AS ar
        FROM ${MATRIX}
       WHERE servico IN (${ph}) AND data_atendimento <> ''
         AND protocolo IN (
           SELECT protocolo FROM ${MATRIX}
            WHERE servico IN (${ph}) AND data_atendimento >= ? AND data_atendimento < ?
         )
    ),
    primeiro_ativo AS (
      SELECT protocolo, MIN(data_atendimento) AS em FROM seg WHERE ar = 'Ativo' GROUP BY protocolo
    ),
    cand AS (
      SELECT seg.*, ROW_NUMBER() OVER (PARTITION BY protocolo ORDER BY data_atendimento) AS rn
        FROM seg
       ${filtrosSegmento.length ? `WHERE ${filtrosSegmento.join(' AND ')}` : ''}
    )
    SELECT c.atendente AS agente,
           c.${eixo} AS t,
           TIMESTAMPDIFF(SECOND, c.data_atendimento, c.data_primeira_mensagem_agente) AS tme,
           TIMESTAMPDIFF(SECOND, c.data_atendimento, c.data_finalizacao) AS tma
      FROM cand c
      ${usaIniciadoAtivo ? 'LEFT JOIN primeiro_ativo pa ON pa.protocolo = c.protocolo' : ''}
     WHERE c.${eixo} >= ? AND c.${eixo} < ?
       ${r.primeiroSegmento ? 'AND c.rn = 1' : ''}
       ${r.somenteFinalizados ? "AND c.data_finalizacao IS NOT NULL AND c.data_finalizacao <> ''" : ''}
       ${usaIniciadoAtivo ? 'AND (pa.em IS NULL OR pa.em >= c.data_atendimento)' : ''}`;

  const bruto = `
    SELECT COUNT(*) AS n FROM ${MATRIX}
     WHERE servico IN (${ph}) AND ${eixo} >= ? AND ${eixo} < ? AND data_atendimento <> ''`;

  const [linhas, total] = await Promise.all([
    query(sql, [...servicos, ...servicos, leituraDe, leituraAte, de, ate]),
    query(bruto, [...servicos, de, ate]),
  ]);
  return {
    linhas: linhas.rows.map((l) => ({ agente: l.agente, t: String(l.t), tme: tempo(l.tme), tma: tempo(l.tma) })),
    bruto: Number(total.rows[0]?.n) || 0,
  };
}

/* --------------------------------------------------------------- Native */

const ehPerdida = (l) => Number(l.perdida) === 1;
const semAgente = (l) => nomeAgente(l.agente) === SEM_AGENTE;

async function linhasNative(filas, regras, periodo) {
  const ph = filas.map(() => '?').join(',');
  const { rows } = await query(
    `SELECT agente, DATE_FORMAT(data_hora, '%Y-%m-%d %H:%i:%s') AS t,
            TIME_TO_SEC(espera) AS tme, TIME_TO_SEC(atendimento) AS tma,
            perdida, desconexao, sentido
       FROM ${NATIVE}
      WHERE fila IN (${ph}) AND data_hora >= ? AND data_hora < ?`,
    [...filas, isoHora(periodo.de), isoHora(periodo.ateExclusivo)],
  );
  const todas = rows.map((l) => ({ ...l, tme: tempo(l.tme), tma: tempo(l.tma) }));

  const r = regras.native;
  const doSentido = todas.filter((l) => {
    if (r.sentido === 'recebida' && l.sentido !== 'Recebida') return false;
    if (r.sentido === 'efetuada' && l.sentido !== 'Efetuada') return false;
    return true;
  });
  const linhas = doSentido.filter((l) => {
    if (r.excluirTransferidas && l.desconexao === 'Transferida') return false;
    if (r.excluirPerdidas && ehPerdida(l)) return false;
    if (r.excluirSemAgente && semAgente(l)) return false;
    return true;
  });
  // as perdidas aparecem no cartão mesmo quando a regra as tira da contagem:
  // ligação que ninguém atendeu é o primeiro número que o supervisor procura
  return { linhas, bruto: todas.length, perdidas: doSentido.filter(ehPerdida).length };
}

/* ---------------------------------------------------------------- tela */

async function ultimos() {
  const [m, n] = await Promise.all([
    query(`SELECT MAX(data_atendimento) AS u FROM ${MATRIX} WHERE data_atendimento >= ?`, [isoHora(maisDias(new Date(), -3))]),
    query(`SELECT DATE_FORMAT(MAX(data_hora), '%Y-%m-%d %H:%i:%s') AS u FROM ${NATIVE}`),
  ]);
  return { matrix: m.rows[0]?.u || null, native: n.rows[0]?.u || null };
}

export async function painel(req) {
  const id = String(req.query.time || '');
  if (!id) throw new ErroDePedido('Escolha um time.');
  const time = timePorId(id);
  if (!time) {
    const e = new Error(`Time "${id}" não existe ou foi arquivado. Escolha outro na lista.`);
    e.status = 404;
    throw e;
  }

  const periodo = periodoPainel(req);
  const efetivo = configEfetiva(time, req.query);
  const { regras } = efetivo;

  const [mx, nt, ultimo] = await Promise.all([
    efetivo.servicos.length ? linhasMatrix(efetivo.servicos, regras, periodo) : null,
    efetivo.filas.length ? linhasNative(efetivo.filas, regras, periodo) : null,
    ultimos(),
  ]);

  const bloco = (dados, extra = {}) => (dados
    ? {
      ativo: true,
      bruto: dados.bruto,
      kpis: { ...resumo(dados.linhas, regras.estatistica), ...extra },
      serie: serie(dados.linhas, regras.estatistica, periodo),
      ranking: ranking(dados.linhas, regras.estatistica),
    }
    : { ativo: false });

  return {
    time: { id: time.id, nome: time.nome, descricao: time.descricao, metas: time.metas },
    padrao: { servicos: time.matrix.servicos, filas: time.native.filas, regras: time.regras },
    efetivo,
    periodo: { de: periodo.deIso, ate: periodo.ateIso, dias: periodo.dias, granularidade: periodo.dias === 1 ? 'hora' : 'dia' },
    matrix: bloco(mx),
    native: bloco(nt, nt ? { perdidas: nt.perdidas } : {}),
    ultimo,
  };
}

/**
 * Opções do editor de time: os serviços e filas que existiram nos últimos 60
 * dias, com o volume de cada um — escolher fila sem saber o tamanho dela é chute.
 */
export async function opcoes() {
  const desde = isoHora(maisDias(new Date(), -60));
  const [s, f] = await Promise.all([
    query(
      `SELECT servico AS nome, COUNT(*) AS n FROM ${MATRIX}
        WHERE data_atendimento >= ? AND servico <> '' GROUP BY servico ORDER BY n DESC`,
      [desde],
    ),
    query(
      `SELECT fila AS nome, COUNT(*) AS n FROM ${NATIVE}
        WHERE data_hora >= ? AND fila <> '' GROUP BY fila ORDER BY n DESC`,
      [desde],
    ),
  ]);
  const mapa = (rows) => rows.map((r) => ({ nome: r.nome, n: Number(r.n) || 0 }));
  return { servicos: mapa(s.rows), filas: mapa(f.rows), dias: 60 };
}
