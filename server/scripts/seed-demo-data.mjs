import { devNull } from 'node:os';
import { createOfflinePrompt } from './offline-operator.mjs';
import { DemoSeedError, readDemoTarget } from './demo-target.mjs';

let database;
let prompt;
const warn = console.warn;

try {
  const [mode, ...extra] = process.argv.slice(2);
  if (!['--dry-run', '--apply'].includes(mode) || extra.length) {
    throw new DemoSeedError('Pass exactly one of --dry-run or --apply.');
  }
  const target = readDemoTarget(process.env);
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new DemoSeedError('An interactive terminal is required.');
  if (mode === '--apply' && !process.env.PASSWORD_PEPPER?.trim()) {
    throw new DemoSeedError('Set the demo backend PASSWORD_PEPPER before applying.');
  }
  prompt = createOfflinePrompt();
  process.stdout.write(`Demo database: ${target.endpoint}\n`);
  await prompt.confirm('Retype the approved demo host:port/database: ', target.endpoint);

  // The connection and pepper are supplied by the operator's shell. The shared
  // database module must never load the project's default dotenv file here.
  process.env.DOTENV_CONFIG_PATH = devNull;
  process.env.DOTENV_CONFIG_QUIET = 'true';
  console.warn = (message, ...args) => {
    if (typeof message !== 'string' || !/^(Committing|Rolling back) transaction .* failed with error /.test(message)) {
      warn(message, ...args);
    }
  };
  ({ default: database } = await import('../database.js'));
  const { checkDemoDataset, seedDemoDataset } = await import('./demo-dataset.mjs');
  const asOf = new Date();
  const plan = await checkDemoDataset(target, asOf);
  process.stdout.write(`Verified demo identity and Administrator-only baseline. Planned additions: ${JSON.stringify(plan)}\n`);

  if (mode === '--apply') {
    await prompt.confirm('Pause the demo backend and other writers. Type SEED DEMO DATA to proceed: ', 'SEED DEMO DATA');
    const { hashPassword } = await import('../security/passwords.mjs');
    const result = await seedDemoDataset(target, { asOf, hashPassword, signal: prompt.signal });
    process.stdout.write(`Committed demo dataset: ${JSON.stringify(result)}\n`);
  } else {
    process.stdout.write('Dry-run complete. The transaction was read-only.\n');
  }
} catch (error) {
  const reason = error instanceof DemoSeedError ? error.message
    : error?.name === 'AbortError' ? 'Cancelled.'
      : (error?.original?.code ?? error?.parent?.code) === '55P03'
        ? 'The database is busy. Stop other writers and try again.'
        : 'The operation failed. Inspect the approved database before retrying.';
  process.stderr.write(`Demo seed: ${reason}\n`);
  process.exitCode = 1;
} finally {
  prompt?.close();
  try {
    await database?.close();
  } catch {
    process.stderr.write('Demo seed: could not close the database connection cleanly.\n');
    process.exitCode = 1;
  }
  console.warn = warn;
}
