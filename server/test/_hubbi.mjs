/**
 * Utilitários dos testes da entrada pelo HUBBI: assina um token no mesmo
 * formato que o HUBBI emite (JWT HS256, 5 min) e devolve variações para os casos
 * de recusa.
 */
import { createHmac, randomUUID } from 'node:crypto';

export const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres-0123';
export const CARTAO_ANALITICOS = 'MZvJ2FUQlrdrO7PDz4mP';
export const CARTAO_CAPA = '5565caa0-5c1c-4b5d-9d0d-acdb6a356432';

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

export function assinar(payload, { segredo = SEGREDO, cabecalho = { alg: 'HS256', typ: 'JWT' } } = {}) {
  const h = b64(cabecalho);
  const p = b64(payload);
  const s = createHmac('sha256', segredo).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}

export function tokenHubbi(extra = {}, opcoes = {}) {
  const agora = Math.floor(Date.now() / 1000);
  return assinar({
    sub: '42',
    email: 'fulano@sebratel.com.br',
    name: 'Fulano de Tal',
    appId: CARTAO_ANALITICOS,
    aud: 'https://atendimentos-dashboard.sebratel.net.br',
    iss: 'hubbi',
    jti: randomUUID(),
    iat: agora,
    exp: agora + 300,
    ...extra,
  }, opcoes);
}
