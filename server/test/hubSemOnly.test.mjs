/**
 * Entrada pelo HUBBI ligada SEM HUB_ONLY: as duas portas convivem. A sessão do
 * HUBBI entra e o login com Google segue o caminho de sempre (aqui um token
 * qualquer cai em 401 comum, e não em 403 HUB_ONLY).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CARTAO_ANALITICOS, SEGREDO, tokenHubbi } from './_hubbi.mjs';

process.env.HUB_SSO_SECRET = SEGREDO;
process.env.HUB_APP_ID = CARTAO_ANALITICOS;
delete process.env.HUB_ONLY;
delete process.env.AUTH_ENABLED;
process.env.FIREBASE_PROJECT_ID = 'projeto-firebase-teste';

const { subirApp } = await import('./_app.mjs');
let app;
before(async () => { app = await subirApp(); });
after(async () => { await app?.fechar(); });

test('config: entrada pelo HUBBI ligada, Firebase continua', async () => {
  const r = await app.chamar('/api/auth/config');
  assert.equal(r.corpo.hubSso, true);
  assert.equal(r.corpo.hubOnly, false);
  assert.equal(r.corpo.projectId, 'projeto-firebase-teste');
});

test('sessão do HUBBI entra; token que não é do HUBBI não leva HUB_ONLY', async () => {
  const t = await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: tokenHubbi() } });
  assert.equal(t.status, 200);
  assert.equal((await app.chamar('/api/me', { token: t.corpo.token })).corpo.via, 'hub');

  const r = await app.chamar('/api/me', { token: 'nao.e.jwt' });
  assert.equal(r.status, 401);
  assert.equal(r.corpo.code, undefined);
});
