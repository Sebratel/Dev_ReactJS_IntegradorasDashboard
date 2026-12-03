import { config } from '../config.js';

const TTL_MS = 30 * 60 * 1000;
let cache = null;
let cachedAt = 0;

/**
 * Ponte agente -> identidade do MatrixGO (`db_matrix.atendente` é texto livre, sem
 * e-mail). Espelha a paginação feita no Power Query original: GET .../agentes?page=N
 * até `result` vir vazio ou `total` ser atingido.
 *
 * Falha no meio da paginação (D-13): a origem parava em silêncio e a lista ficava
 * parcial, com agentes sumindo das telas sem aviso. Aqui o erro vai para o log e a
 * lista incompleta NÃO entra no cache: se há uma lista completa anterior, ela
 * continua valendo; se não há, a parcial é usada só nesta chamada, e a próxima
 * tenta de novo.
 */
export async function agentesMatrix() {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache;

  const linhas = [];
  let page = 1;
  let falha = null;
  for (;;) {
    const url = new URL(config.matrixApi.url);
    url.searchParams.set('page', String(page));
    let data;
    try {
      const resp = await fetch(url, { headers: { Authorization: config.matrixApi.token } });
      if (!resp.ok) { falha = `HTTP ${resp.status} na página ${page}`; break; }
      data = await resp.json();
    } catch (err) {
      falha = `${err.message} na página ${page}`;
      break;
    }
    const result = data.result || [];
    if (!result.length) break;
    linhas.push(...result);
    if (linhas.length >= (data.total || 0)) break;
    page += 1;
  }

  const porAgente = new Map();
  for (const linha of linhas) {
    if (!porAgente.has(linha.agente)) porAgente.set(linha.agente, linha);
  }
  const lista = [...porAgente.values()];

  if (falha) {
    console.error(`[matrixApi] lista de agentes incompleta (${lista.length} lidos): ${falha}`
      + (cache ? ' — mantida a lista anterior' : ' — usada só nesta consulta, sem cache'));
    if (cache) return cache;
    // marca para o mapa de agentes também não guardar esta lista (model/agentes.js)
    Object.defineProperty(lista, 'parcial', { value: true });
    return lista;
  }

  cache = lista;
  cachedAt = Date.now();
  return cache;
}

let cacheTags = null;
let cacheTagsEm = 0;

/**
 * Cadastro de tags do MatrixGO: `GET /rest/v1/tag?page=N`, 100 por página, com
 * `{ cod_tag, nom_tag, dat_cadastro }` em `rows` e o total de páginas em `pages`.
 *
 * Não existe variável própria: o endereço sai do mesmo host de `MATRIX_API_URL`
 * (que aponta para `/rest/v1/agentes`) e usa o mesmo token — conferido em
 * 03/12/2026, 397 tags em 4 páginas. Assim a stack não precisa de variável nova.
 *
 * O que ela acrescenta à base, que já tem toda tag USADA: a data de cadastro (é o
 * que mostra uma tag nova) e as tags cadastradas que ninguém usou no período.
 * Mesma regra da lista de agentes: lista incompleta não entra no cache.
 */
export async function catalogoTags() {
  if (cacheTags && Date.now() - cacheTagsEm < TTL_MS) return cacheTags;
  if (!config.matrixApi.url || !config.matrixApi.token) {
    throw new Error('MATRIX_API_URL/MATRIX_API_TOKEN não configurados');
  }

  const linhas = [];
  try {
    let paginas = 1;
    for (let page = 1; page <= paginas && page <= 50; page += 1) {
      const url = new URL('/rest/v1/tag', config.matrixApi.url);
      url.searchParams.set('page', String(page));
      const resp = await fetch(url, {
        headers: { Authorization: config.matrixApi.token },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} na página ${page} do cadastro de tags`);
      const data = await resp.json();
      paginas = Number(data.pages) || 1;
      if (!data.rows?.length) break;
      linhas.push(...data.rows);
    }
  } catch (err) {
    // um cadastro velho serve melhor do que nenhum: tag nova é rara
    console.error(`[matrixApi] cadastro de tags: ${err.message}${cacheTags ? ' — mantido o anterior' : ''}`);
    if (cacheTags) return cacheTags;
    throw err;
  }

  cacheTags = linhas.map((r) => ({
    cod: r.cod_tag,
    nome: String(r.nom_tag ?? '').trim(),
    // 'AAAA-MM-DD HH:MM:SS' em hora local; a data basta e não passa por Date
    cadastro: r.dat_cadastro ? String(r.dat_cadastro).slice(0, 10) : null,
  })).filter((r) => r.nome);
  cacheTagsEm = Date.now();
  return cacheTags;
}
