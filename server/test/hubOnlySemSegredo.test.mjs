/**
 * HUB_ONLY=true sem HUB_SSO_SECRET é IGNORADO: o painel funciona exatamente como
 * hoje (aqui, sem FIREBASE_PROJECT_ID, no modo sem autenticação). Um erro de
 * configuração não pode trancar todo mundo para fora.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CARTAO_ANALITICOS, tokenHubbi } from './_hubbi.mjs';

delete process.env.HUB_SSO_SECRET;
delete process.env.FIREBASE_PROJECT_ID;
delete process.env.AUTH_ENABLED;
process.env.HUB_APP_ID = CARTAO_ANALITICOS;
process.env.HUB_ONLY = 'true';

const { subirApp } = await import('./_app.mjs');
let app;
before(async () => { app = await subirApp(); });
after(async () => { await app?.fechar(); });

test('config: HUB_ONLY desligado e login como antes', async () => {
  assert.equal(app.config.hub.only, false);
  assert.equal(app.config.hub.sso, false);
  const r = await app.chamar('/api/auth/config');
  assert.equal(r.corpo.hubOnly, false);
  assert.equal(r.corpo.hubSso, false);
  assert.equal(r.corpo.habilitado, false);
});

test('a troca do token do HUBBI não existe sem segredo', async () => {
  const r = await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: tokenHubbi() } });
  assert.equal(r.status, 404);
});

test('comportamento de hoje preservado: sem auth, /api/me entra como admin local', async () => {
  const r = await app.chamar('/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.corpo.email, 'dev@local');
});
