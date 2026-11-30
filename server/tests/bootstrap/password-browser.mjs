import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';
import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { verifyBackend, loadEnvironment } from '../../../cypress/safety/node.mjs';
import { verifyPasswordTabs } from './password-tabs.mjs';

export async function runPasswordBrowser({ client, root, env, database, pgPort, pgPassword, password, launch, waitFor }) {
  const cache = process.env.CYPRESS_CACHE_FOLDER;
  if (!cache) throw new Error('Set the dedicated local Cypress cache folder.');
  await access(join(cache, '15.20.0', 'Cypress', 'Cypress.exe'));
  for (const port of [8080, 56379]) {
    const listener = createServer();
    await new Promise((resolve, reject) => listener.once('error', reject).listen(port, 'localhost', resolve));
    await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  }
  console.log('Browser fixture ports are available.');

  const { rows: [admin] } = await client.query('SELECT id, "roleId" FROM users WHERE "userName" = $1', ['initial-admin']);
  const { rows: [ordinaryRole] } = await client.query(
    'INSERT INTO roles (name, description, "createdAt", "updatedAt") VALUES ($1, $2, now(), now()) RETURNING id',
    ['Synthetic reader', 'Disposable verification role'],
  );
  for (const [name, roleId, date, restricted] of [
    ['synthetic-recipient', ordinaryRole.id, '2025-01-01', false],
    ['synthetic-peer', admin.roleId, '2025-03-09', false],
    ['synthetic-restricted', ordinaryRole.id, '2025-03-09', true],
    ['synthetic-tab-reader', ordinaryRole.id, '2025-01-01', false],
  ]) {
    const { rows: [account] } = await client.query(`
      INSERT INTO users ("userName", "roleId", "firstName", "lastName", password, "dateOfStart",
        "isRestricted", "causeOfRestriction", "dateOfRestriction", "createdAt", "updatedAt")
      SELECT $1, $2, 'Synthetic', 'Account', password, $3::timestamptz,
        $4, CASE WHEN $4 THEN 'Synthetic restriction' END, CASE WHEN $4 THEN now() END, now(), now()
      FROM users WHERE id = $5 RETURNING id
    `, [name, roleId, date + 'T00:00:00Z', restricted, admin.id]);
    for (const [type, content] of [
      ['email', `${name}@example.test`],
      ['phoneNumber', `+12025550${String(account.id).padStart(3, '0')}`],
      ['telegramId', `#234567${account.id}`],
      ['telegramPhoneNumber', `+12025551${String(account.id).padStart(3, '0')}`],
    ]) {
      await client.query(`
        INSERT INTO "user-contacts" ("userId", type, content, "isRestricted", "createdAt", "updatedAt")
        VALUES ($1, $2, $3, false, now(), now())
      `, [account.id, type, content]);
    }
  }
  const { rows: [restricted] } = await client.query('SELECT id FROM users WHERE "userName" = $1', ['synthetic-restricted']);
  console.log('Synthetic browser accounts initialized.');

  const target = `postgresql://postgres@127.0.0.1:${pgPort}/${database}`;
  const testFile = join(root, 'browser.env');
  await writeFile(testFile, [
    'NODE_ENV=test', 'E2E_MODE=live', 'PORT=8080',
    'DB_USERNAME=postgres', `DB_PASSWORD=${pgPassword}`, `DB_LINK_TEST=127.0.0.1:${pgPort}/${database}`,
    `PASSWORD_PEPPER=${env.PASSWORD_PEPPER}`, `JWT_ACCESS_SECRET=${env.JWT_ACCESS_SECRET}`,
    `JWT_REFRESH_SECRET=${env.JWT_REFRESH_SECRET}`, 'LOG_LEVEL=silent',
    `E2E_DB_ALLOWLIST=${JSON.stringify([target])}`, `E2E_RESET_AUTHORIZATION="RESET ${target}"`,
    `E2E_RUN_ID=${randomBytes(20).toString('hex')}`,
  ].join('\n'), { flag: 'wx', mode: 0o600 });
  const runtime = {
    SystemRoot: env.SystemRoot, PATH: env.PATH, USERPROFILE: process.env.USERPROFILE,
    ProgramFiles: process.env.ProgramFiles, 'ProgramFiles(x86)': process.env['ProgramFiles(x86)'],
    LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA,
    TEMP: root, TMP: root, E2E_MODE: 'live', CYPRESS_USE_STUBS: '0',
    CYPRESS_CACHE_FOLDER: cache, E2E_ENV_FILE: testFile,
  };
  const backend = launch(['cypress/safety/backend.mjs'], runtime);
  await waitFor(async () => backend.done ||
    (await fetch('http://localhost:8080/healthz').catch(() => null))?.status === 200, 'identity-bound browser API');
  const context = loadEnvironment(runtime, true);
  await verifyBackend(context);
  console.log('The browser API identity matches the disposable database.');
  const frontend = launch(['node_modules/@angular/cli/bin/ng.js', 'serve', '--configuration', 'e2e',
    '--host', 'localhost', '--port', '56379', '--no-hmr', '--no-live-reload'], runtime);
  for (let attempt = 0; attempt < 150; attempt++) {
    if (frontend.done) throw new Error('Browser frontend exited before startup.');
    const response = await fetch('http://localhost:56379/i18n/en.json').catch(() => null);
    if (response?.status === 200) break;
    if (attempt === 149) throw new Error('Browser frontend did not start.');
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  console.log('The Angular E2E build is serving on loopback.');
  let livePassed = false;
  try {
    await runPasswordSpec(launch, { ...runtime, APPDATA: root, CYPRESS_PHASE_PASSWORD_REHEARSAL: '1',
      CYPRESS_PHASE_PASSWORD: password, CYPRESS_PHASE_RESTRICTED_ID: String(restricted.id) }, 'live');
    livePassed = true;
    console.log('Verified real Angular, Express and disposable PostgreSQL password workflows in Chrome.');
  } catch {
    console.error('The real-stack Cypress journey failed.');
  }
  await verifyPasswordTabs({ chrome: join(runtime.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    root, runId: context.env.E2E_RUN_ID, password, userName: 'synthetic-tab-reader' });
  await runPasswordSpec(launch, { ...runtime, APPDATA: root, E2E_MODE: 'stub', CYPRESS_USE_STUBS: '1' }, 'stub');
  if (!livePassed) throw new Error('The real-stack Cypress journey did not pass.');
}

async function runPasswordSpec(launch, runtime, mode) {
  console.log(`Running the password management ${mode} browser spec.`);
  const browser = launch(['node_modules/cypress/bin/cypress', 'run', '--headless', '--browser', 'chrome',
    '--spec', `cypress/e2e/password-management.${mode}.cy.ts`, '--env', `USE_STUBS=${runtime.CYPRESS_USE_STUBS},API_URL=http://localhost:8080`,
    '--config', 'screenshotOnRunFailure=false,video=false,screenshotsFolder=false'], runtime);
  const status = await Promise.race([browser.exit, delay(240000, null, { ref: false })]);
  if (status === null) browser.child.kill();
  const output = (browser.stdout + browser.stderr).replace(/\u001b\[[\d;?]*[A-Za-z]/g, '');
  for (const [pattern, label] of [
    [/Can't run because no spec files were found/i, 'Cypress did not select a spec.'],
    [/Browser: .* was not found|browser.*not found|invalid browser/i, 'Cypress did not find the requested browser.'],
    [/Cypress failed to start/i, 'Cypress failed during browser startup.'],
    [/Unable to connect to|unable to verify that your server/i, 'Cypress could not reach the local frontend.'],
    [/configFile is invalid|configured.*error|setupNodeEvents.*error/i, 'Cypress rejected its configuration.'],
    [/Expected to find element: .*dateOfStart/i, 'The start-date column was missing in the browser fixture.'],
    [/Expected to find content: 'initial-admin'/i, 'The bootstrap administrator row did not render.'],
    [/expected .* to contain text .*\d{2}\/\d{2}\/\d{4}/i, 'The rendered calendar date did not match the fixture.'],
    [/bootstrap row in real API response/i, 'The response did not include the expected synthetic bootstrap row.'],
    [/Webpack Compilation Error|Module not found|Cannot find module/i, 'The browser spec compilation or module load failed.'],
    [/error outside of a test/i, 'Cypress reported a failure before the scenario started.'],
    [/before each hook/i, 'Cypress reported a setup hook failure.'],
  ]) if (pattern.test(output)) console.log(label);
  // Cypress failures can print requests, cookies or entered values. Emit only fixed counters and
  // source locations from this spec. The browser output stays in process memory.
  for (const line of output.split(/\r?\n/)) {
    if (/^\s*│\s*(?:Tests|Passing|Failing|Pending|Skipped|Screenshots|Video):\s+(?:\d+|false)\s+│\s*$/.test(line)) {
      console.log(line.trim());
    }
    const location = /password-management\.(?:live|stub)\.cy\.ts:\d+:\d+/.exec(line);
    if (location) console.log(location[0]);
    const stage = /Password browser stage: (?:startup|administrator sign-in|Users calendar and localization|privileged target denial|ordinary reset and disclosure|prior session and restriction denial|mandatory and voluntary changes) \((?:assertion|browser command)\)\./.exec(line);
    if (stage) console.log(stage[0]);
  }
  if (status !== 0) throw new Error(`Password ${mode} browser verification did not pass.`);
}
