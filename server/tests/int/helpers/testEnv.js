import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import request from 'supertest';

const envPath = fileURLToPath(
  new URL('../../../.env.test', import.meta.url),
);
const isolatedEnvPath = process.env.CARDS_TEST_ENV_FILE;

process.env.NODE_ENV = 'test';

const loaded = dotenv.config({
  path: isolatedEnvPath ?? envPath,
  override: true,
});
if (isolatedEnvPath && loaded.error) {
  throw new Error('Could not load the isolated integration database environment');
}

const testDatabase =
  process.env.DB_LINK_TEST ?? '';

const target = new URL(`postgres://${testDatabase}`);
if (
  process.env.NODE_ENV !== 'test' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) ||
  target.searchParams.has('host') ||
  !/^\/test_[a-z0-9_]+$/.test(target.pathname)
) {
  throw new Error(
    'Integration tests must use a dedicated test database',
  );
}

let sequelize;

beforeAll(async () => {
  const [
    { default: app, initInfrastructure },
    { default: database },
  ] = await Promise.all([
    import('../../../app.js'),
    import('../../../database.js'),
  ]);

  sequelize = database;

  await initInfrastructure();

  global.api = request(app);
});

beforeEach(async () => {
  await sequelize.truncate({
    cascade: true,
    restartIdentity: true,
  });
});

afterAll(async () => {
  await sequelize.close();

  delete global.api;
});
