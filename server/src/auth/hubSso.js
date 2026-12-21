import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Entrada pelo HUBBI (bi.sebratel.net.br) — 17/12/2026.
 *
 * O HUBBI abre este painel (num iframe, ou numa aba nova quando o cartão é um
 * link http) com `?sso_token=<jwt>` na URL do cartão. O JWT é HS256, assinado com
 * o segredo do HUBBI (`HUBBI_SSO_SECRET` lá, `HUB_SSO_SECRET` aqui), e traz
 * `{ sub, email, name, appId, aud, iss: 'hubbi', jti, iat, exp }`, com 5 minutos
 * de validade.
 *
 * Aqui ele é conferido e trocado por uma SESSÃO PRÓPRIA do painel (8 h), assinada
 * com uma chave DERIVADA do segredo. Chave derivada e formato diferente impedem
 * a troca nos dois sentidos: o token do HUBBI não serve como sessão e a sessão não
 * serve como token do HUBBI.
 *
 * O token só diz QUEM é. Papel, power user e telas continuam vindo do
 * `access.json` pelo e-mail, exatamente como no login com Google.
 *
 * Mesmo modelo do Hub Apps (Marketing, Antifraude e outros), com uma diferença:
 * um painel pode ter VÁRIOS cartões no HUBBI (um por tela), então `HUB_APP_ID` é
 * uma LISTA e o `appId` do token precisa estar nela.
 */

export const DOMINIO_HUB = 'sebratel.com.br';
export const SESSAO_PREFIXO = 'inh1';
const SESSAO_TTL_S = 8 * 60 * 60;
/**
 * Teto da RENOVAÇÃO, contado da entrada pelo HUBBI (21/12/2026).
 *
 * A sessão de 8 h derrubava o telão no meio do dia. Agora ela desliza: enquanto
 * a tela está aberta e pedindo dado, o front troca a sessão por outra antes de
 * vencer (`POST /api/auth/hub/renovar`). Sem teto, uma sessão vazada viveria para
 * sempre — e este painel não fica sabendo se a pessoa perdeu o cartão no HUBBI.
 * Com 30 dias, o telão pede uma entrada nova pelo HUBBI uma vez por mês.
 */
export const SESSAO_MAX_S = 30 * 24 * 60 * 60;
const EMISSOR = 'hubbi';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const deB64url = (s) => Buffer.from(String(s), 'base64url');

function iguais(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  // timingSafeEqual exige o mesmo tamanho; comparar o tamanho antes não vaza o conteúdo
  return x.length === y.length && timingSafeEqual(x, y);
}

function lerJson(parte) {
  try {
    const v = JSON.parse(deB64url(parte).toString('utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** `"a, b ,c"` → `['a','b','c']`. Aceita também um array já pronto. */
export function listaDeIds(valor) {
  const itens = Array.isArray(valor) ? valor : String(valor ?? '').split(',');
  return itens.map((s) => String(s).trim()).filter(Boolean);
}

export class ErroHub extends Error {
  constructor(motivo) {
    super(`token do HUBBI recusado: ${motivo}`);
    this.motivo = motivo;
  }
}

// ---- uso único -------------------------------------------------------------
// Hash do token até o `exp`. Em memória basta: a stack tem um contêiner só.
// Com réplicas, isto precisa ir para um armazenamento compartilhado (Redis).
const usados = new Map(); // sha256 -> exp (s)

function marcarUso(token, exp, agora) {
  for (const [h, e] of usados) if (e <= agora) usados.delete(h);
  const h = createHash('sha256').update(token).digest('hex');
  if (usados.has(h)) return false;
  usados.set(h, exp);
  return true;
}

/** Só para os testes. */
export function _limparUsados() { usados.clear(); }

/**
 * Confere o token do HUBBI. Devolve `{ email, nome, appId }` ou lança `ErroHub`.
 *
 * O algoritmo é FIXO: o `alg` do cabeçalho precisa ser exatamente HS256 e nunca
 * escolhe nada — `none`, RS256 ou qualquer outro valor é recusado antes de olhar
 * a assinatura.
 *
 * `appIds` é a lista de cartões do HUBBI que podem abrir este painel.
 */
export function conferirTokenHub(token, { segredo, appIds, agora = Math.floor(Date.now() / 1000) } = {}) {
  const aceitos = listaDeIds(appIds);
  if (!segredo || !aceitos.length) throw new ErroHub('entrada pelo HUBBI desligada');
  if (typeof token !== 'string' || token.length > 4096) throw new ErroHub('formato');
  const partes = token.split('.');
  if (partes.length !== 3) throw new ErroHub('formato');
  const [h, p, s] = partes;

  const cab = lerJson(h);
  if (!cab || cab.alg !== 'HS256') throw new ErroHub('algoritmo');
  if (cab.typ !== undefined && cab.typ !== 'JWT') throw new ErroHub('tipo');

  const esperada = b64url(createHmac('sha256', segredo).update(`${h}.${p}`).digest());
  if (!iguais(s, esperada)) throw new ErroHub('assinatura');

  const c = lerJson(p);
  if (!c) throw new ErroHub('payload');
  const { exp, iat } = c;
  if (!Number.isFinite(exp) || !Number.isFinite(iat)) throw new ErroHub('datas');
  if (exp <= agora) throw new ErroHub('vencido');
  if (iat > agora + 60) throw new ErroHub('emitido no futuro');
  if (exp - iat > 600) throw new ErroHub('validade longa demais');
  // `iss` ausente é tolerado (formato do Hub Apps); presente, tem de ser o HUBBI
  if (c.iss !== undefined && c.iss !== EMISSOR) throw new ErroHub('emissor');
  const appId = String(c.appId ?? '').trim();
  if (!appId || !aceitos.includes(appId)) throw new ErroHub('cartão fora da lista');

  const email = String(c.email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email) || !email.endsWith(`@${DOMINIO_HUB}`)) {
    throw new ErroHub('domínio');
  }

  // por último: um token recusado por outro motivo não queima o uso
  if (!marcarUso(token, exp, agora)) throw new ErroHub('reuso');

  return { email, nome: String(c.name || email), appId };
}

// ---- sessão própria --------------------------------------------------------
function chaveSessao(segredo) {
  return createHmac('sha256', segredo).update('integradoras-dashboard:sessao-hubbi:v1').digest();
}

export const ehSessaoHub = (token) => typeof token === 'string' && token.startsWith(`${SESSAO_PREFIXO}.`);

/**
 * `ini` é o instante da entrada pelo HUBBI e atravessa as renovações intacto: é
 * dele que se conta o teto. Sessão nova (vinda do token do HUBBI) começa agora.
 */
export function emitirSessao({ email, nome, ini }, { segredo, agora = Math.floor(Date.now() / 1000) }) {
  const inicio = Number.isFinite(ini) ? ini : agora;
  const corpo = b64url(JSON.stringify({
    email, nome, via: 'hub', ini: inicio, iat: agora, exp: Math.min(agora + SESSAO_TTL_S, inicio + SESSAO_MAX_S),
  }));
  const base = `${SESSAO_PREFIXO}.${corpo}`;
  const sig = b64url(createHmac('sha256', chaveSessao(segredo)).update(base).digest());
  const exp = Math.min(agora + SESSAO_TTL_S, inicio + SESSAO_MAX_S);
  return { token: `${base}.${sig}`, expiraEm: exp * 1000, limiteEm: (inicio + SESSAO_MAX_S) * 1000 };
}

/** Devolve `{ email, nome, foto, via: 'hub', ini }` ou null. */
export function conferirSessao(token, { segredo, agora = Math.floor(Date.now() / 1000) }) {
  if (!segredo || !ehSessaoHub(token)) return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const base = `${partes[0]}.${partes[1]}`;
  const esperada = b64url(createHmac('sha256', chaveSessao(segredo)).update(base).digest());
  if (!iguais(partes[2], esperada)) return null;
  const c = lerJson(partes[1]);
  if (!c || c.via !== 'hub' || !Number.isFinite(c.exp) || c.exp <= agora) return null;
  const email = String(c.email || '').toLowerCase();
  if (!email.endsWith(`@${DOMINIO_HUB}`)) return null;
  // sessão emitida antes do teto existir não tem `ini`: conta do `iat` dela
  const ini = Number.isFinite(c.ini) ? c.ini : c.iat;
  return { email, nome: c.nome || email, foto: null, via: 'hub', ini };
}

/**
 * Troca uma sessão válida por outra, com o mesmo `ini`. Null quando a sessão
 * não vale ou quando o teto acabou — aí só uma entrada nova pelo HUBBI resolve.
 */
export function renovarSessao(token, { segredo, agora = Math.floor(Date.now() / 1000) }) {
  const s = conferirSessao(token, { segredo, agora });
  if (!s || !Number.isFinite(s.ini)) return null;
  // menos de 1 minuto de teto não vale um token novo: deixa vencer e pede o HUBBI
  if (s.ini + SESSAO_MAX_S - agora < 60) return null;
  return emitirSessao(s, { segredo, agora });
}
