/**
 * Entrada pelo HUBBI (bi.sebratel.net.br) — 17/12/2026.
 *
 * O HUBBI abre o painel com `?sso_token=<jwt>` na URL do cartão. Este módulo
 * troca esse token, de uso único, pela sessão própria do painel
 * (`POST /api/auth/hub`) e a guarda no sessionStorage.
 *
 * sessionStorage, e não localStorage nem cookie, de propósito: a sessão fica
 * presa à aba (ou ao quadro) que o HUBBI abriu. Colar o link numa aba nova
 * começa sem sessão — e, com HUB_ONLY, cai na tela "Acesse pelo HUBBI".
 *
 * Fica FORA do React: o token é de uso único e o efeito duplo do StrictMode faria
 * a segunda troca falhar. A promessa é memorizada pelo mesmo motivo, e o token
 * sai da URL antes de qualquer outra coisa (não fica no histórico nem vaza em
 * Referer).
 */
import { tokenAtual as tokenDoFirebase } from './firebase';

const CHAVE = 'integradoras-dashboard-hubbi';
export const ehSessaoHub = (t) => typeof t === 'string' && t.startsWith('inh1.');

export function lerSessaoHub() {
  try {
    const d = JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
    return d?.token && ehSessaoHub(d.token) && d.expiraEm > Date.now() ? d : null;
  } catch {
    return null;
  }
}

export function limparSessaoHub() {
  try { sessionStorage.removeItem(CHAVE); } catch { /* sem armazenamento */ }
}

function gravarSessaoHub(dados) {
  try { sessionStorage.setItem(CHAVE, JSON.stringify(dados)); } catch { /* sem armazenamento */ }
}

/**
 * Com HUB_ONLY o token do Firebase nunca sai do navegador, nem por engano de
 * uma sessão Google guardada de antes. O SessionProvider liga isto ao ler a
 * configuração pública do servidor.
 */
let somenteHub = false;
export function definirSomenteHub(v) { somenteHub = !!v; }

/**
 * Renovação da sessão do HUBBI (21/12/2026) — o que mantém o telão de pé.
 *
 * A sessão dura 8 h; quando falta menos da metade, a próxima requisição troca
 * a sessão por uma nova antes de sair. O telão pede dado a cada minuto e as
 * outras telas a cada 2, então qualquer aba aberta se renova sozinha. O teto
 * de 30 dias desde a entrada pelo HUBBI fica no servidor.
 *
 * Renovar é OTIMIZAÇÃO: se falhar, a sessão atual continua valendo até o fim.
 * Quem decide que a sessão acabou é o 401 de verdade, nunca esta função.
 *  - recusa do servidor (teto, sem telas): para de tentar nesta aba;
 *  - falha de rede: tenta de novo, no máximo uma vez por minuto.
 */
const RENOVAR_QUANDO_FALTAR_MS = 4 * 60 * 60 * 1000;
const INTERVALO_TENTATIVA_MS = 60 * 1000;
let renovando = null;
let recusada = false;
let ultimaTentativa = 0;

async function renovarSeFaltarPouco(hub) {
  if (recusada || hub.expiraEm - Date.now() > RENOVAR_QUANDO_FALTAR_MS) return;
  if (!renovando) {
    if (Date.now() - ultimaTentativa < INTERVALO_TENTATIVA_MS) return;
    ultimaTentativa = Date.now();
    renovando = (async () => {
      try {
        const r = await fetch('/api/auth/hub/renovar', {
          method: 'POST',
          headers: { Authorization: `Bearer ${hub.token}` },
        });
        const d = await r.json().catch(() => ({}));
        if (r.ok && ehSessaoHub(d.token) && d.expiraEm > hub.expiraEm) {
          gravarSessaoHub({ token: d.token, expiraEm: d.expiraEm, limiteEm: d.limiteEm });
        } else if (r.ok || (r.status >= 400 && r.status < 500)) {
          // `ok` sem ganho de prazo = já no teto: insistir não estende nada
          recusada = true;
          console.warn('[hubbi] renovação recusada:', d.error || r.status);
        }
      } catch {
        /* rede: a sessão atual segue valendo; tenta de novo depois */
      } finally {
        renovando = null;
      }
    })();
  }
  await renovando;
}

/**
 * Para o telão avisar antes de cair: quando a sessão do HUBBI desta aba vence e
 * se a renovação já foi recusada (teto de 30 dias). Null fora da sessão do HUBBI.
 */
export function estadoSessaoHub() {
  const hub = lerSessaoHub();
  return hub ? { expiraEm: hub.expiraEm, recusada } : null;
}

/**
 * Token para a requisição atual: a sessão do HUBBI tem precedência; sem ela,
 * o ID token do Firebase (login com Google), a não ser com HUB_ONLY.
 */
export async function tokenDaSessao(forcar = false) {
  const hub = lerSessaoHub();
  if (hub) {
    await renovarSeFaltarPouco(hub);
    return (lerSessaoHub() || hub).token;
  }
  if (somenteHub) return null;
  return tokenDoFirebase(forcar);
}

let entrada = null;
let erroEntrada = null;
export const erroEntradaHub = () => erroEntrada;

/** Troca o `?sso_token=` da URL, se houver. Idempotente. */
export function iniciarEntradaHub() {
  if (entrada) return entrada;
  entrada = (async () => {
    let url;
    try { url = new URL(window.location.href); } catch { return; }
    const sso = url.searchParams.get('sso_token');
    if (!sso) return;
    url.searchParams.delete('sso_token');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    try {
      const r = await fetch('/api/auth/hub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: sso }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !ehSessaoHub(d.token)) {
        // um link novo do HUBBI substitui a sessão antiga só se for válido
        erroEntrada = d.error || 'Não foi possível entrar pelo HUBBI.';
        return;
      }
      gravarSessaoHub({ token: d.token, expiraEm: d.expiraEm });
      recusada = false;
    } catch {
      erroEntrada = 'Não foi possível falar com o servidor para entrar pelo HUBBI.';
    }
  })();
  return entrada;
}
