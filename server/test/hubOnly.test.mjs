/**
 * HUB_ONLY ligado: só entra quem vem do HUBBI, pelas rotas reais do servidor.
 * AUTH_ENABLED=false e ADMIN_EMAILS estão aqui de propósito — nenhum dos dois
 * pode abrir exceção.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CARTAO_ANALITICOS, CARTAO_CAPA, SEGREDO, tokenHubbi } from './_hubbi.mjs';

process.env.HUB_SSO_SECRET = SEGREDO;
process.env.HUB_APP_ID = ` ${CARTAO_ANALITICOS} , ${CARTAO_CAPA} `;
process.env.HUB_ONLY = 'true';
process.env.AUTH_ENABLED = 'false';
process.env.FIREBASE_PROJECT_ID = 'projeto-firebase-teste';
process.env.ADMIN_EMAILS = 'chefe@sebratel.com.br';
process.env.HUB_URL = 'https://bi.sebratel.net.br';

const { subirApp } = await import('./_app.mjs');
let app;
before(async () => { app = await subirApp(); });
after(async () => { await app?.fechar(); });

async function entrar(extra) {
  const r = await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: tokenHubbi(extra) } });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}

test('config pública avisa HUB_ONLY e não entrega o projeto Firebase', async () => {
  const r = await app.chamar('/api/auth/config');
  assert.equal(r.status, 200);
  assert.equal(r.corpo.hubOnly, true);
  assert.equal(r.corpo.hubSso, true);
  assert.equal(r.corpo.habilitado, true, 'AUTH_ENABLED=false não pode desligar o login com HUB_ONLY');
  assert.equal(r.corpo.projectId, '');
  assert.equal(r.corpo.hubUrl, 'https://bi.sebratel.net.br');
  assert.ok(!JSON.stringify(r.corpo).includes(SEGREDO));
});

test('rota de dados sem sessão = 401', async () => {
  const r = await app.chamar('/api/geral/native/serie');
  assert.equal(r.status, 401);
  assert.equal((await app.chamar('/api/me')).status, 401);
});

test('token válido do HUBBI vira sessão e a sessão é aceita', async () => {
  const s = await entrar();
  assert.match(s.token, /^inh1\./);
  assert.ok(s.expiraEm > Date.now());
  assert.equal(s.usuario.email, 'fulano@sebratel.com.br');

  const me = await app.chamar('/api/me', { token: s.token });
  assert.equal(me.status, 200);
  assert.equal(me.corpo.email, 'fulano@sebratel.com.br');
  assert.equal(me.corpo.via, 'hub');
  assert.equal(me.corpo.papel, 'viewer', 'quem não está no cadastro entra com o papel padrão');
});

test('o segundo cartão da lista também entra; papel vem do cadastro', async () => {
  const s = await entrar({ appId: CARTAO_CAPA, email: 'chefe@sebratel.com.br' });
  const me = await app.chamar('/api/me', { token: s.token });
  assert.equal(me.corpo.papel, 'admin');
});

test('reuso, cartão fora da lista, vencido e domínio de fora são recusados com 401', async () => {
  const t = tokenHubbi();
  assert.equal((await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: t } })).status, 200);
  assert.equal((await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: t } })).status, 401);

  const agora = Math.floor(Date.now() / 1000);
  for (const extra of [{ appId: 'cartao-de-outro-painel' }, { iat: agora - 400, exp: agora - 10 }, { email: 'x@gmail.com' }]) {
    const r = await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: { token: tokenHubbi(extra) } });
    assert.equal(r.status, 401, JSON.stringify(extra));
    assert.equal(r.corpo.token, undefined);
  }
  assert.equal((await app.chamar('/api/auth/hub', { metodo: 'POST', corpo: {} })).status, 401);
});

test('token do Google (sessão antiga) é recusado com 403 HUB_ONLY, inclusive de admin', async () => {
  // formato de ID token do Firebase; não chega a ser conferido
  const google = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IngifQ.eyJlbWFpbCI6ImNoZWZlQHNlYnJhdGVsLmNvbS5iciJ9.assinatura';
  for (const caminho of ['/api/me', '/api/geral/native/serie', '/api/access/users']) {
    const r = await app.chamar(caminho, { token: google });
    assert.equal(r.status, 403, caminho);
    assert.equal(r.corpo.code, 'HUB_ONLY');
  }
});

test('o token cru do HUBBI não serve como sessão', async () => {
  const r = await app.chamar('/api/me', { token: tokenHubbi() });
  assert.equal(r.status, 403);
  assert.equal(r.corpo.code, 'HUB_ONLY');
});

test('sessão adulterada é 401', async () => {
  const s = await entrar();
  const r = await app.chamar('/api/me', { token: `${s.token.slice(0, -2)}xx` });
  assert.equal(r.status, 401);
});

test('renovar: a sessão do HUBBI vira outra, válida, e a antiga segue até vencer', async () => {
  const s = await entrar();
  const r = await app.chamar('/api/auth/hub/renovar', { metodo: 'POST', token: s.token });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.match(r.corpo.token, /^inh1\./);
  assert.ok(r.corpo.expiraEm >= s.expiraEm);
  assert.ok(r.corpo.limiteEm > Date.now() + 29 * 24 * 3600 * 1000);
  assert.equal((await app.chamar('/api/me', { token: r.corpo.token })).status, 200);
});

test('renovar sem sessão, com sessão adulterada ou com o token cru do HUBBI = 401', async () => {
  assert.equal((await app.chamar('/api/auth/hub/renovar', { metodo: 'POST' })).status, 401);
  const s = await entrar();
  assert.equal((await app.chamar('/api/auth/hub/renovar', { metodo: 'POST', token: `${s.token}x` })).status, 401);
  assert.equal((await app.chamar('/api/auth/hub/renovar', { metodo: 'POST', token: tokenHubbi() })).status, 403);
});
