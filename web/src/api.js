import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { encerrarSessao } from './auth/session.jsx';
import { ehSessaoHub, limparSessaoHub, tokenDaSessao } from './auth/hub';

/** Monta a querystring ignorando o que está vazio. */
export function buildQuery(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    qs.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  return qs.toString();
}

/**
 * ÚNICO caminho de saída para a API. Todo `fetch` do dashboard passa por aqui.
 *
 * Isso não é zelo estético: um `fetch` cru esquecido num botão sai sem cabeçalho
 * de autorização, toma 401 em silêncio, a ação nunca acontece — e ainda parece
 * ter funcionado, porque o cache do front recarrega de todo jeito.
 *
 * O 401 é tratado com UMA renovação forçada antes de desistir. Só se a segunda
 * tentativa também falhar a sessão é encerrada: derrubar na primeira falha
 * transformaria um token vencido em cache (coisa normal) em logout.
 */
export async function apiFetch(url, opcoes = {}) {
  let usado = null;
  const comToken = async (forcar) => {
    const token = await tokenDaSessao(forcar).catch(() => null);
    usado = token;
    return fetch(url, {
      ...opcoes,
      headers: {
        ...(opcoes.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  };

  let resp = await comToken(false);
  // HUB_ONLY é fim de sessão, não "sem permissão": volta à tela do HUBBI, sem laço
  if (resp.status === 403) {
    const corpo = await resp.clone().json().catch(() => null);
    if (corpo?.code === 'HUB_ONLY') {
      limparSessaoHub();
      encerrarSessao('hub_only', `${url} recusou: só pelo HUBBI`);
    }
    return resp;
  }
  // a sessão do HUBBI não se renova: 401 com ela é fim, sem segunda tentativa
  if (resp.status === 401 && ehSessaoHub(usado)) {
    limparSessaoHub();
    encerrarSessao('expirada', `${url} devolveu 401 com a sessão do HUBBI`);
    return resp;
  }
  if (resp.status === 401) {
    resp = await comToken(true);
    if (resp.status === 401) {
      encerrarSessao('expirada', `${url} devolveu 401 mesmo após renovar o token`);
    }
  }
  return resp;
}

async function apiGet(path, params) {
  const qs = buildQuery(params);
  const url = `/api/geral${path}${qs ? `?${qs}` : ''}`;
  const resp = await apiFetch(url);
  if (!resp.ok) {
    let detalhe = '';
    try { detalhe = (await resp.json()).error || ''; } catch { /* corpo não-JSON */ }
    const erro = new Error(detalhe || `Falha ao carregar dados (${resp.status})`);
    erro.status = resp.status;
    throw erro;
  }
  return resp.json();
}

/** Chamadas administrativas — mesmo cliente, mesma renovação de token. */
export async function apiAdmin(caminho, opcoes = {}) {
  const resp = await apiFetch(`/api${caminho}`, {
    ...opcoes,
    headers: {
      ...(opcoes.body ? { 'content-type': 'application/json' } : {}),
      ...(opcoes.headers || {}),
    },
  });
  const corpo = await resp.json().catch(() => null);
  if (!resp.ok) {
    const erro = new Error(corpo?.error || `Erro ${resp.status}`);
    erro.status = resp.status;
    throw erro;
  }
  return corpo;
}

/**
 * Botão de atualizar da barra do topo: descarta o cache do servidor e refaz as
 * consultas da tela. Sem limpar o lado do servidor, o botão não faria nada
 * visível durante o TTL — e o de Quartis é de 15 minutos.
 */
export function useAtualizarAgora() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiAdmin('/cache/limpar', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useHealth() {
  return useQuery({ queryKey: ['health'], queryFn: () => apiGet('/health'), refetchInterval: 60000, retry: 1 });
}

export function useMeta() {
  return useQuery({ queryKey: ['meta'], queryFn: () => apiGet('/meta'), refetchInterval: 120000 });
}

export function useNativeSerie(filtros) {
  return useQuery({ queryKey: ['native', 'serie', filtros], queryFn: () => apiGet('/native/serie', filtros) });
}

export function useNativeDetalhado(filtros) {
  return useQuery({ queryKey: ['native', 'detalhado', filtros], queryFn: () => apiGet('/native/detalhado', filtros) });
}

export function useNativeFaixas(filtros) {
  return useQuery({ queryKey: ['native', 'faixas', filtros], queryFn: () => apiGet('/native/faixas', filtros) });
}

/** As opções dos slicers dependem só do período, não das outras marcações. */
export function useNativeFiltros(periodo) {
  return useQuery({
    queryKey: ['native', 'filtros', periodo],
    queryFn: () => apiGet('/native/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

export function useMatrixSerie(filtros) {
  return useQuery({ queryKey: ['matrix', 'serie', filtros], queryFn: () => apiGet('/matrix/serie', filtros) });
}

export function useMatrixDetalhado(filtros) {
  return useQuery({ queryKey: ['matrix', 'detalhado', filtros], queryFn: () => apiGet('/matrix/detalhado', filtros) });
}

export function useMatrixFaixas(filtros) {
  return useQuery({ queryKey: ['matrix', 'faixas', filtros], queryFn: () => apiGet('/matrix/faixas', filtros) });
}

export function useMatrixFiltros(periodo) {
  return useQuery({
    queryKey: ['matrix', 'filtros', periodo],
    queryFn: () => apiGet('/matrix/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

/** `qual` = 'csat-matrix' ou 'csat-native' — as duas telas têm a mesma forma. */
export function useCsatSerie(qual, filtros) {
  return useQuery({ queryKey: [qual, 'serie', filtros], queryFn: () => apiGet(`/${qual}/serie`, filtros) });
}

export function useCsatDetalhado(qual, filtros) {
  return useQuery({ queryKey: [qual, 'detalhado', filtros], queryFn: () => apiGet(`/${qual}/detalhado`, filtros) });
}

export function useCsatFiltros(qual, periodo) {
  return useQuery({
    queryKey: [qual, 'filtros', periodo],
    queryFn: () => apiGet(`/${qual}/filtros`, periodo),
    staleTime: 5 * 60000,
  });
}

/** `qual` = 'matrix' | 'native' | 'elleven' — as três tabelas da PRODUTIVIDADE. */
export function useProdutividade(qual, filtros) {
  return useQuery({
    queryKey: ['produtividade', qual, filtros],
    queryFn: () => apiGet(`/produtividade/${qual}`, filtros),
  });
}

export function useProdutividadeFiltros(periodo) {
  return useQuery({
    queryKey: ['produtividade', 'filtros', periodo],
    queryFn: () => apiGet('/produtividade/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

export function useSupAcompanhamento(filtros) {
  return useQuery({ queryKey: ['sup', 'acompanhamento', filtros], queryFn: () => apiGet('/sup/acompanhamento', filtros) });
}

export function useSupEntrantes(filtros) {
  return useQuery({ queryKey: ['sup', 'entrantes', filtros], queryFn: () => apiGet('/sup/entrantes', filtros) });
}

export function useSupMassivas(filtros) {
  return useQuery({ queryKey: ['sup', 'massivas', filtros], queryFn: () => apiGet('/sup/massivas', filtros) });
}

export function useAnaliticoAtendimento(filtros) {
  return useQuery({ queryKey: ['analiticos', 'atendimento', filtros], queryFn: () => apiGet('/analiticos/atendimento', filtros) });
}

/** Toda tag do período, sem regra de exclusão — a aba Analíticos · Tags. */
export function useAnaliticoTags(filtros) {
  return useQuery({ queryKey: ['analiticos', 'tags', filtros], queryFn: () => apiGet('/analiticos/tags', filtros) });
}

/** Quem entrou na IA de vendas e não chegou a um atendente — Analíticos · IA Comercial. */
export function useAnaliticoIaComercial(filtros) {
  return useQuery({ queryKey: ['analiticos', 'ia-comercial', filtros], queryFn: () => apiGet('/analiticos/ia-comercial', filtros) });
}

export function useAnaliticoHsm(filtros) {
  return useQuery({ queryKey: ['analiticos', 'hsm', filtros], queryFn: () => apiGet('/analiticos/hsm', filtros) });
}

export function useAnaliticoCx(filtros) {
  return useQuery({ queryKey: ['analiticos', 'cx', filtros], queryFn: () => apiGet('/analiticos/cx', filtros) });
}

export function useAnaliticoCxDetalhe(filtros) {
  return useQuery({ queryKey: ['analiticos', 'cx', 'detalhe', filtros], queryFn: () => apiGet('/analiticos/cx/detalhamento', filtros) });
}

/** Disparo de CX cruzado com o atendimento gerado e a resposta da pesquisa. */
export function useAnaliticoCxCruzado(filtros) {
  return useQuery({ queryKey: ['analiticos', 'cx', 'cruzado', filtros], queryFn: () => apiGet('/analiticos/cx/cruzado', filtros) });
}

/**
 * Disparos do n8n com a reconciliação contra o relatório da Meta. Vive na tela
 * de HSM: é a outra metade do funil de envio.
 */
export function useAnaliticoDisparos(filtros) {
  return useQuery({ queryKey: ['analiticos', 'disparos', filtros], queryFn: () => apiGet('/analiticos/disparos', filtros) });
}

/**
 * Mensagens de um motivo de não entrega. `ativo` mantém a consulta desligada
 * até alguém abrir um motivo — são centenas de linhas que ninguém pediu ainda.
 */
export function useAnaliticoHsmFalhas(filtros, ativo) {
  return useQuery({
    queryKey: ['analiticos', 'hsm', 'falhas', filtros],
    queryFn: () => apiGet('/analiticos/hsm/falhas', filtros),
    enabled: !!ativo,
  });
}

export function useAnaliticosFiltros(periodo) {
  return useQuery({
    queryKey: ['analiticos', 'filtros', periodo],
    queryFn: () => apiGet('/analiticos/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

export function useSupResumo(qual, filtros) {
  return useQuery({ queryKey: ['sup', qual, 'resumo', filtros], queryFn: () => apiGet(`/sup/${qual}/resumo`, filtros) });
}

export function useSupDetalhamento(qual, filtros) {
  return useQuery({ queryKey: ['sup', qual, 'detalhamento', filtros], queryFn: () => apiGet(`/sup/${qual}/detalhamento`, filtros) });
}

export function useSupFiltros(periodo) {
  return useQuery({
    queryKey: ['sup', 'filtros', periodo],
    queryFn: () => apiGet('/sup/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

export function useQuartis(filtros) {
  return useQuery({ queryKey: ['quartis', filtros], queryFn: () => apiGet('/quartis', filtros) });
}

/** Janela em que a base de avaliações tem dado (no Native, a pesquisa da URA começa em 01/09/2026). */
export function useCsatCobertura(qual) {
  return useQuery({
    queryKey: [qual, 'cobertura'],
    queryFn: () => apiGet(`/${qual}/cobertura`),
    staleTime: 10 * 60000,
  });
}

/**
 * Total de linhas do relatório detalhado no recorte (D-10). A tabela mostra as 500
 * mais recentes; com o total, a tela diz "500 de N" em vez de deixar parecer tudo.
 * `caminho` = '/matrix/detalhado', '/native/detalhado', '/csat-matrix/detalhado'...
 */
export function useTotalDetalhado(caminho, filtros) {
  return useQuery({
    queryKey: ['total', caminho, filtros],
    queryFn: () => apiGet(`${caminho}/total`, filtros),
    staleTime: 60000,
  });
}

/** Todas as linhas do recorte, para o CSV (D-10, opção B). */
export function buscarTodas(caminho, filtros) {
  return apiGet(caminho, { ...filtros, limite: 'todos' });
}

/** Opções dos slicers de métrica dos QUARTIS (D-08). */
export function useQuartisFiltros(periodo) {
  return useQuery({
    queryKey: ['quartis', 'filtros', periodo],
    queryFn: () => apiGet('/quartis/filtros', periodo),
    staleTime: 5 * 60000,
  });
}

/* ------------------------------------------------ painel por time (telão) */

/** Times em uso. Curto no cache: o admin pode ter acabado de criar um. */
export function usePainelTimes() {
  return useQuery({ queryKey: ['painel', 'times'], queryFn: () => apiGet('/painel/times'), staleTime: 30000 });
}

/**
 * Dados do painel de um time. Recarrega sozinho a cada minuto — é tela de
 * telão, ninguém vai clicar em atualizar. O servidor segura 45 s em cache, então
 * dez telões do mesmo time fazem uma consulta só.
 */
export function usePainel(filtros, { ativo = true } = {}) {
  return useQuery({
    queryKey: ['painel', 'dados', filtros],
    queryFn: () => apiGet('/painel', filtros),
    enabled: ativo && !!filtros.time,
    refetchInterval: 60000,
    refetchIntervalInBackground: true,
    // enquanto a personalização recalcula, o telão segura o número anterior em
    // vez de piscar o "carregando" — mas só do MESMO time, senão mostraria o
    // número de outro time sob o nome novo
    placeholderData: (anterior, consulta) => (consulta?.queryKey?.[2]?.time === filtros.time ? anterior : undefined),
  });
}

/** Serviços e filas dos últimos 60 dias, com volume — só quando o editor abre. */
export function usePainelOpcoes(ativo) {
  return useQuery({
    queryKey: ['painel', 'opcoes'],
    queryFn: () => apiGet('/painel/opcoes'),
    enabled: !!ativo,
    staleTime: 10 * 60000,
  });
}
