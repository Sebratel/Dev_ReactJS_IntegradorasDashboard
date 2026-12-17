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
 * Token para a requisição atual: a sessão do HUBBI tem precedência; sem ela,
 * o ID token do Firebase (login com Google), a não ser com HUB_ONLY.
 */
export async function tokenDaSessao(forcar = false) {
  const hub = lerSessaoHub();
  if (hub) return hub.token;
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
    } catch {
      erroEntrada = 'Não foi possível falar com o servidor para entrar pelo HUBBI.';
    }
  })();
  return entrada;
}
