/**
 * Conferência do token do HUBBI e da sessão própria do painel (auth/hubSso.js).
 * Funções puras: não lê variável de ambiente nem sobe servidor.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  _limparUsados, conferirSessao, conferirTokenHub, emitirSessao, ehSessaoHub, listaDeIds,
  renovarSessao, SESSAO_MAX_S,
} from '../src/auth/hubSso.js';
import {
  CARTAO_ANALITICOS, CARTAO_CAPA, SEGREDO, assinar, tokenHubbi,
} from './_hubbi.mjs';

const opcoes = { segredo: SEGREDO, appIds: [CARTAO_ANALITICOS, CARTAO_CAPA] };
const motivo = (fn) => {
  try { fn(); } catch (e) { return e.motivo; }
  return 'aceito';
};

beforeEach(() => _limparUsados());

test('token válido do HUBBI entra e devolve quem é', () => {
  const quem = conferirTokenHub(tokenHubbi(), opcoes);
  assert.equal(quem.email, 'fulano@sebratel.com.br');
  assert.equal(quem.nome, 'Fulano de Tal');
  assert.equal(quem.appId, CARTAO_ANALITICOS);
});

test('o mesmo token não entra duas vezes (uso único)', () => {
  const t = tokenHubbi();
  conferirTokenHub(t, opcoes);
  assert.equal(motivo(() => conferirTokenHub(t, opcoes)), 'reuso');
});

test('token recusado por outro motivo não queima o uso', () => {
  const t = tokenHubbi();
  assert.equal(motivo(() => conferirTokenHub(t, { ...opcoes, appIds: ['outro'] })), 'cartão fora da lista');
  assert.equal(motivo(() => conferirTokenHub(t, opcoes)), 'aceito');
});

test('token vencido é recusado', () => {
  const agora = Math.floor(Date.now() / 1000);
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ iat: agora - 400, exp: agora - 100 }), opcoes)), 'vencido');
});

test('validade maior que 600 s é recusada', () => {
  const agora = Math.floor(Date.now() / 1000);
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ iat: agora, exp: agora + 3600 }), opcoes)), 'validade longa demais');
});

test('assinatura com outro segredo é recusada', () => {
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({}, { segredo: 'outro-segredo-qualquer-com-32-caracteres!' }), opcoes)), 'assinatura');
});

test('payload adulterado depois de assinado é recusado', () => {
  const [h, , s] = tokenHubbi().split('.');
  const p = Buffer.from(JSON.stringify({ email: 'chefe@sebratel.com.br', appId: CARTAO_ANALITICOS })).toString('base64url');
  assert.equal(motivo(() => conferirTokenHub(`${h}.${p}.${s}`, opcoes)), 'assinatura');
});

test('alg "none" é recusado', () => {
  const t = tokenHubbi();
  const [, p] = t.split('.');
  const h = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.equal(motivo(() => conferirTokenHub(`${h}.${p}.`, opcoes)), 'algoritmo');
});

test('alg RS256 é recusado mesmo com HMAC válido (confusão de algoritmo)', () => {
  const t = tokenHubbi({}, { cabecalho: { alg: 'RS256', typ: 'JWT' } });
  assert.equal(motivo(() => conferirTokenHub(t, opcoes)), 'algoritmo');
});

test('appId fora da lista é recusado', () => {
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ appId: 'cartao-de-outro-painel' }), opcoes)), 'cartão fora da lista');
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ appId: undefined }), opcoes)), 'cartão fora da lista');
});

test('lista com 2 ids: os dois cartões entram', () => {
  assert.equal(conferirTokenHub(tokenHubbi({ appId: CARTAO_ANALITICOS }), opcoes).appId, CARTAO_ANALITICOS);
  assert.equal(conferirTokenHub(tokenHubbi({ appId: CARTAO_CAPA }), opcoes).appId, CARTAO_CAPA);
});

test('lista de ids aceita espaços, vírgula sobrando e um id só', () => {
  assert.deepEqual(listaDeIds(` ${CARTAO_ANALITICOS} ,${CARTAO_CAPA}, `), [CARTAO_ANALITICOS, CARTAO_CAPA]);
  assert.deepEqual(listaDeIds(CARTAO_CAPA), [CARTAO_CAPA]);
  assert.deepEqual(listaDeIds(''), []);
  const quem = conferirTokenHub(tokenHubbi({ appId: CARTAO_CAPA }), { segredo: SEGREDO, appIds: ` ${CARTAO_CAPA} ` });
  assert.equal(quem.appId, CARTAO_CAPA);
});

test('e-mail de fora do domínio é recusado', () => {
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ email: 'alguem@gmail.com' }), opcoes)), 'domínio');
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ email: 'x@sebratel.com.br.evil.com' }), opcoes)), 'domínio');
});

test('emissor diferente do HUBBI é recusado; sem iss é tolerado', () => {
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ iss: 'outro' }), opcoes)), 'emissor');
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi({ iss: undefined }), opcoes)), 'aceito');
});

test('sem segredo ou sem lista de cartões a entrada fica desligada', () => {
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi(), { segredo: '', appIds: [CARTAO_ANALITICOS] })), 'entrada pelo HUBBI desligada');
  assert.equal(motivo(() => conferirTokenHub(tokenHubbi(), { segredo: SEGREDO, appIds: '' })), 'entrada pelo HUBBI desligada');
});

test('sessão emitida volta como via hub; token do HUBBI não serve como sessão', () => {
  const { token, expiraEm } = emitirSessao({ email: 'fulano@sebratel.com.br', nome: 'Fulano' }, { segredo: SEGREDO });
  assert.ok(ehSessaoHub(token));
  assert.ok(expiraEm > Date.now() + 7 * 3600 * 1000);
  const s = conferirSessao(token, { segredo: SEGREDO });
  assert.deepEqual({ ...s, ini: undefined }, {
    email: 'fulano@sebratel.com.br', nome: 'Fulano', foto: null, via: 'hub', ini: undefined,
  });
  assert.ok(Number.isFinite(s.ini), 'a sessão carrega o instante da entrada pelo HUBBI');
  assert.equal(conferirSessao(tokenHubbi(), { segredo: SEGREDO }), null);
});

test('sessão vencida, adulterada ou de outro segredo é recusada', () => {
  const agora = Math.floor(Date.now() / 1000);
  const velha = emitirSessao({ email: 'a@sebratel.com.br', nome: 'A' }, { segredo: SEGREDO, agora: agora - 9 * 3600 });
  assert.equal(conferirSessao(velha.token, { segredo: SEGREDO }), null);

  const { token } = emitirSessao({ email: 'a@sebratel.com.br', nome: 'A' }, { segredo: SEGREDO });
  assert.equal(conferirSessao(token, { segredo: 'outro-segredo-qualquer-com-32-caracteres!' }), null);

  // sessão assinada com o segredo CRU (e não com a chave derivada) não vale
  const [pre, corpo] = token.split('.');
  const crua = createHmac('sha256', SEGREDO).update(`${pre}.${corpo}`).digest('base64url');
  assert.equal(conferirSessao(`${pre}.${corpo}.${crua}`, { segredo: SEGREDO }), null);

  // um JWT do HUBBI com o prefixo trocado também não
  assert.equal(conferirSessao(`inh1.${assinar({ email: 'a@sebratel.com.br', via: 'hub', exp: agora + 60 }).split('.')[1]}.x`, { segredo: SEGREDO }), null);
});

// ---- renovação (telão) ------------------------------------------------------
const quem = { email: 'fulano@sebratel.com.br', nome: 'Fulano' };

test('renovar devolve sessão nova, mais longa, com a MESMA entrada (ini)', () => {
  const agora = Math.floor(Date.now() / 1000);
  const primeira = emitirSessao(quem, { segredo: SEGREDO, agora: agora - 5 * 3600 });
  const nova = renovarSessao(primeira.token, { segredo: SEGREDO, agora });
  assert.ok(nova && ehSessaoHub(nova.token));
  assert.ok(nova.expiraEm > primeira.expiraEm);
  assert.equal(conferirSessao(nova.token, { segredo: SEGREDO, agora }).ini, agora - 5 * 3600);
});

test('sessão vencida não se renova (renovar não ressuscita)', () => {
  const agora = Math.floor(Date.now() / 1000);
  const velha = emitirSessao(quem, { segredo: SEGREDO, agora: agora - 9 * 3600 });
  assert.equal(renovarSessao(velha.token, { segredo: SEGREDO, agora }), null);
});

test('renovações sucessivas param no teto de 30 dias desde a entrada', () => {
  const t0 = Math.floor(Date.now() / 1000) - SESSAO_MAX_S + 3 * 3600; // entrou há 29 dias e 21 h
  let atual = emitirSessao(quem, { segredo: SEGREDO, agora: t0 });
  let agora = t0;
  let renovacoes = 0;
  // de 4 em 4 horas, como o telão faz; nunca passa do teto
  for (;;) {
    agora += 4 * 3600;
    if (agora > t0 + SESSAO_MAX_S + 3600) break;
    const nova = renovarSessao(atual.token, { segredo: SEGREDO, agora: Math.min(agora, Math.floor(atual.expiraEm / 1000) - 1) });
    if (!nova) break;
    assert.ok(nova.expiraEm <= (t0 + SESSAO_MAX_S) * 1000, 'a sessão nunca passa do teto');
    atual = nova;
    renovacoes += 1;
  }
  assert.ok(renovacoes >= 1);
  assert.equal(atual.expiraEm, (t0 + SESSAO_MAX_S) * 1000);
  assert.equal(renovarSessao(atual.token, { segredo: SEGREDO, agora: t0 + SESSAO_MAX_S - 30 }), null);
});

test('sessão emitida antes do teto existir (sem ini) conta do próprio iat', () => {
  const agora = Math.floor(Date.now() / 1000);
  const { token } = emitirSessao(quem, { segredo: SEGREDO, agora: agora - 3600 });
  const [pre, corpo] = token.split('.');
  const c = JSON.parse(Buffer.from(corpo, 'base64url').toString());
  delete c.ini;
  const corpoSemIni = Buffer.from(JSON.stringify(c)).toString('base64url');
  const chave = createHmac('sha256', SEGREDO).update('integradoras-dashboard:sessao-hubbi:v1').digest();
  const sig = createHmac('sha256', chave).update(`${pre}.${corpoSemIni}`).digest('base64url');
  const antiga = `${pre}.${corpoSemIni}.${sig}`;
  assert.equal(conferirSessao(antiga, { segredo: SEGREDO, agora }).ini, agora - 3600);
  assert.ok(renovarSessao(antiga, { segredo: SEGREDO, agora }));
});
