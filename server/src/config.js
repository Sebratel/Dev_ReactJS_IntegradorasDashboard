import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// .env pode estar em dashboard/.env, dashboard/server/.env, na raiz do projeto ou
// no diretório de trabalho — mesma busca em cascata do dashboard comercial.
for (const candidate of [
  path.resolve(__dirname, '../../../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (fs.existsSync(candidate)) dotenv.config({ path: candidate });
}

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

/**
 * Entrada pelo HUBBI: só existe com o segredo E pelo menos um id de cartão.
 * `HUB_APP_ID` é uma LISTA separada por vírgula — um painel pode ter vários
 * cartões no HUBBI (este tem /analiticos e /capa). `HUB_ONLY=true` sem os dois
 * é ignorado (com aviso no boot), para um erro de configuração não trancar todo
 * mundo para fora.
 */
const hubAppIds = String(process.env.HUB_APP_ID || '').split(',').map((s) => s.trim()).filter(Boolean);
const hubSso = Boolean(process.env.HUB_SSO_SECRET && hubAppIds.length);
const hubOnly = hubSso && String(process.env.HUB_ONLY || '').trim().toLowerCase() === 'true';

export const config = {
  port: num(process.env.PORT, 8080),
  publicDir: process.env.PUBLIC_DIR || path.resolve(__dirname, '../public'),

  // elleven (PostgreSQL, ERP/CRM Voalle) — dsn=dbVoalle no Power BI
  elleven: {
    host: process.env.DB_ELLEVEN_HOST,
    database: process.env.DB_ELLEVEN_DATABASE,
    user: process.env.DB_ELLEVEN_USER,
    password: process.env.DB_ELLEVEN_PASSWORD,
    port: num(process.env.DB_ELLEVEN_PORT, 5432),
    max: num(process.env.DB_ELLEVEN_POOL, 5),
    statement_timeout: num(process.env.DB_ELLEVEN_TIMEOUT_MS, 60000),
    connect_timeout: num(process.env.DB_ELLEVEN_CONNECT_TIMEOUT_MS, 15000),
  },

  // DB_Massives (MariaDB) — dsn=dbMaria no Power BI
  maria: {
    host: process.env.DB_MARIA_HOST,
    database: process.env.DB_MARIA_DATABASE,
    user: process.env.DB_MARIA_USER,
    password: process.env.DB_MARIA_PASSWORD,
    port: num(process.env.DB_MARIA_PORT, 3306),
    connectionLimit: num(process.env.DB_MARIA_POOL, 5),
    timeout_ms: num(process.env.DB_MARIA_TIMEOUT_MS, 60000),
  },

  /**
   * Usuário de ESCRITA só para os pesos dos QUARTIS (aba Pesos das Configurações).
   * Separado de propósito: o usuário principal continua somente-leitura, e este deve
   * ter apenas SELECT e UPDATE em DB_Technical_Support.workloads_quartiles. Sem ele
   * a aba abre em modo leitura. Host e porta são os do MariaDB acima.
   */
  pesos: {
    user: process.env.DB_PESOS_USER || '',
    password: process.env.DB_PESOS_PASSWORD || '',
  },

  // Ponte agente -> identidade (nome livre em db_matrix/db_native não tem e-mail).
  // Achadas embutidas no Power Query original; movidas para variável de ambiente aqui.
  matrixApi: {
    url: process.env.MATRIX_API_URL,
    token: process.env.MATRIX_API_TOKEN,
  },
  nativeApi: {
    tokenUrl: process.env.NATIVE_API_TOKEN_URL,
    usersUrl: process.env.NATIVE_API_USERS_URL,
    bearer: process.env.NATIVE_API_BEARER,
    username: process.env.NATIVE_API_USERNAME,
    password: process.env.NATIVE_API_PASSWORD,
  },

  /**
   * Autenticação por Firebase (não por Google Identity Services).
   *
   * A escolha não é estilo: o GSI baixa `accounts.google.com/gsi/client` em tempo
   * de execução e o botão de login não reage atrás do firewall da Sebratel. O
   * `comercial_pbi`, de onde este dashboard herda quase tudo, usa GSI — e por
   * isso NÃO serve de referência de autenticação. Ver `auth/firebaseToken.js`.
   *
   * `habilitado` fica FALSO por padrão: liga sozinho quando alguém preenche
   * FIREBASE_PROJECT_ID. Assim ninguém precisa mexer em código no dia em que o
   * projeto Firebase for criado, e o dashboard continua abrindo até então.
   */
  auth: {
    // HUB_ONLY força o login: AUTH_ENABLED=false (ou a falta de
    // FIREBASE_PROJECT_ID) não pode abrir o que o HUB_ONLY fechou.
    habilitado: hubOnly || (process.env.AUTH_ENABLED !== undefined
      ? String(process.env.AUTH_ENABLED).toLowerCase() !== 'false'
      : !!process.env.FIREBASE_PROJECT_ID),
    // com HUB_ONLY o projeto Firebase nem sai do servidor: não há botão do Google
    firebaseProjectId: hubOnly ? '' : (process.env.FIREBASE_PROJECT_ID || ''),
    dominio: (process.env.ALLOWED_DOMAIN || 'sebratel.com.br').toLowerCase(),
  },

  /**
   * Entrada pelo HUBBI. Ver `auth/hubSso.js`.
   *
   * Com HUB_ONLY não há exceção: nem ADMIN_EMAILS, nem power user, nem login
   * com Google. A porta de emergência é HUB_ONLY=false + redeploy.
   */
  hub: {
    segredo: process.env.HUB_SSO_SECRET || '',
    appIds: hubAppIds,
    sso: hubSso,
    only: hubOnly,
    url: process.env.HUB_URL || 'https://bi.sebratel.net.br',
  },

  // Onde ficam papéis, permissões por tela, parâmetros e a chave de IA cifrada.
  // Em Docker isto tem de ser um volume, senão a configuração morre com o container.
  accessPath: process.env.ACCESS_PATH
    ? path.resolve(process.env.ACCESS_PATH)
    : path.resolve(__dirname, '../data/access.json'),
};

export function assertConfig() {
  const missing = [];
  if (!config.elleven.host) missing.push('DB_ELLEVEN_HOST');
  if (!config.elleven.database) missing.push('DB_ELLEVEN_DATABASE');
  if (!config.maria.host) missing.push('DB_MARIA_HOST');
  if (!config.maria.database) missing.push('DB_MARIA_DATABASE');
  if (missing.length) {
    throw new Error(`Variáveis de ambiente ausentes: ${missing.join(', ')}`);
  }
}
