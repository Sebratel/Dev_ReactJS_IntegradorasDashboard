import { test } from 'node:test';
import assert from 'node:assert/strict';

// o model importa o pool do MariaDB; sem host ele só não conecta (nada aqui consulta)
const { configEfetiva, nomesCurtos, periodoPainel, MAX_DIAS_PAINEL } = await import('../src/model/painel.js');
const { REGRAS_PADRAO, normalizarRegras } = await import('../src/model/painelTimes.js');

const time = {
  id: 'vendas',
  matrix: { servicos: ['17295-SEBRATEL COMERCIAL VENDAS RECEPTIVAS'] },
  native: { filas: ['FILA_ATD_VENDAS'] },
  regras: normalizarRegras({}),
};

test('padrão das regras reproduz o painel do Grafana', () => {
  assert.equal(REGRAS_PADRAO.matrix.sentido, 'receptivo');
  assert.equal(REGRAS_PADRAO.matrix.primeiroSegmento, true);
  assert.equal(REGRAS_PADRAO.matrix.excluirIniciadoAtivo, true);
  assert.equal(REGRAS_PADRAO.matrix.somenteFinalizados, true);
  assert.equal(REGRAS_PADRAO.matrix.eixo, 'entrada');
  assert.equal(REGRAS_PADRAO.native.sentido, 'todos');
});

test('sem nada na URL vale o padrão do time', () => {
  const e = configEfetiva(time, {});
  assert.deepEqual(e.servicos, time.matrix.servicos);
  assert.deepEqual(e.filas, time.native.filas);
  assert.deepEqual(e.regras, time.regras);
});

test('a URL personaliza regras e filas por cima do time', () => {
  const e = configEfetiva(time, { mTransf: '1', mPrimeiro: '0', nSentido: 'recebida', estat: 'mediana', fila: 'A,B' });
  assert.equal(e.regras.matrix.excluirTransferidos, true);
  assert.equal(e.regras.matrix.primeiroSegmento, false);
  assert.equal(e.regras.native.sentido, 'recebida');
  assert.equal(e.regras.estatistica, 'mediana');
  assert.deepEqual(e.filas, ['A', 'B']);
  assert.deepEqual(e.servicos, time.matrix.servicos);
});

test('"-" desliga o canal; valor inválido cai no padrão', () => {
  const e = configEfetiva(time, { fila: '-', mSentido: 'qualquer', estat: 'moda' });
  assert.deepEqual(e.filas, []);
  assert.equal(e.regras.matrix.sentido, 'receptivo');
  assert.equal(e.regras.estatistica, 'media');
});

test('nome do serviço com espaço duplo não é normalizado', () => {
  const e = configEfetiva(time, { servico: 'BACKOFFICE  VENDAS EXTERNA' });
  assert.deepEqual(e.servicos, ['BACKOFFICE  VENDAS EXTERNA']);
});

test('nome curto tira o setor repetido, em qualquer ordem', () => {
  const c = nomesCurtos(['Ana Pires - Vendas Interno', 'Juliana Silva - Vendas Interno', 'Backoffice - Victória', 'Raquel - Backoffice']);
  assert.equal(c.get('Ana Pires - Vendas Interno'), 'Ana Pires');
  assert.equal(c.get('Backoffice - Victória'), 'Victória');
  assert.equal(c.get('Raquel - Backoffice'), 'Raquel');
});

test('nome curto que colide fica inteiro', () => {
  const c = nomesCurtos(['Ana - Vendas', 'Ana - Backoffice', 'Bia - Vendas', 'Caio - Backoffice']);
  assert.equal(c.get('Ana - Vendas'), 'Ana - Vendas');
  assert.equal(c.get('Ana - Backoffice'), 'Ana - Backoffice');
  assert.equal(c.get('Bia - Vendas'), 'Bia');
});

test('período: sem datas é hoje; acima do teto é recusado com a mensagem', () => {
  const p = periodoPainel({ query: {} });
  assert.equal(p.dias, 1);
  assert.throws(
    () => periodoPainel({ query: { de: '2026-01-01', ate: '2026-12-21' } }),
    (err) => err.status === 400 && err.message.includes(String(MAX_DIAS_PAINEL)),
  );
});
