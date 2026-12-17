/**
 * Sobe as rotas reais (admin + dados) num Express de teste, numa porta livre.
 * As variáveis de ambiente precisam estar definidas ANTES de chamar isto: o
 * config.js as lê na importação, por isso os imports aqui são dinâmicos.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function subirApp() {
  if (!process.env.ACCESS_PATH) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integradoras-teste-'));
    process.env.ACCESS_PATH = path.join(dir, 'access.json');
  }
  const { default: express } = await import('express');
  const { admin } = await import('../src/routes/admin.js');
  const { geral } = await import('../src/routes/geral.js');
  const { config } = await import('../src/config.js');

  const app = express();
  app.use(express.json());
  app.use('/api', admin);
  app.use('/api/geral', geral);

  const server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  const chamar = async (caminho, { metodo = 'GET', token, corpo } = {}) => {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(corpo ? { 'Content-Type': 'application/json' } : {}),
      },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  };

  return { config, chamar, fechar: () => new Promise((ok) => server.close(ok)) };
}
