import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { API_URL, FRONTEND_URL } from '../../../cypress/safety/policy.mjs';

async function waitFor(check, label) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw new Error(`Timed out at ${label}.`);
}

const approvedFrontend = `globalThis.__approveE2EFrontend = identity => {
  if (location.origin !== ${JSON.stringify(FRONTEND_URL)} || identity.frontendUrl !== location.origin ||
      identity.apiUrl !== ${JSON.stringify(API_URL)} || identity.production !== false) {
    throw new Error('Unapproved disposable frontend identity.');
  }
}`;

export async function verifyPasswordTabs({ chrome, root, runId, password, userName }) {
  const profile = join(root, 'two-tabs-chrome');
  const child = spawn(chrome, ['--headless=new', '--disable-background-networking', '--disable-sync',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', `--user-data-dir=${profile}`, 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  let spawnError;
  child.once('error', error => { spawnError = error; });
  const exit = new Promise(resolve => child.once('close', resolve));
  let socket;
  let stage = 'local Chromium startup';

  try {
    const [port, endpoint] = await waitFor(async () => {
      if (child.exitCode !== null || spawnError) throw new Error('Two-tab Chromium could not start.');
      const lines = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => ''))
        .trim().split(/\r?\n/);
      return lines.length === 2 ? lines : null;
    }, 'two-tab debugging port');
    socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('Local browser connection failed.')), { once: true });
    });
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener('close', () => {
      for (const command of pending.values()) command.reject(new Error('Local browser disconnected.'));
      pending.clear();
    });
    const mutations = [];
    let dropResponse = false;
    function send(method, params = {}, sessionId) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    }
    let routingFailed = false;
    socket.addEventListener('message', ({ data }) => {
      const event = JSON.parse(data);
      if (event.id) {
        const command = pending.get(event.id);
        pending.delete(event.id);
        if (event.error) command?.reject(new Error('A local browser command failed.'));
        else command?.resolve(event.result);
      }
      if (event.method !== 'Fetch.requestPaused') return;
      const { request, requestId, responseStatusCode } = event.params;
      const url = new URL(request.url);
      const api = url.origin === API_URL && url.pathname.startsWith('/api/');
      const frontend = url.origin === FRONTEND_URL && !url.pathname.startsWith('/api/');
      const method = request.method;
      const change = api && url.pathname === '/api/session/password' && method === 'PATCH';
      let action;
      if (responseStatusCode !== undefined) {
        if (change) mutations.push({ tab: event.sessionId, status: responseStatusCode });
        if (change && dropResponse && responseStatusCode === 200) {
          dropResponse = false;
          action = send('Fetch.failRequest', { requestId, errorReason: 'ConnectionClosed' }, event.sessionId);
        } else {
          action = send('Fetch.continueResponse', { requestId }, event.sessionId);
        }
      } else if (frontend || api) {
        const headers = Object.entries(request.headers).map(([name, value]) => ({ name, value: String(value) }));
        if (api && method !== 'OPTIONS') headers.push({ name: 'x-e2e-run-id', value: runId });
        action = send('Fetch.continueRequest', { requestId, headers, interceptResponse: change }, event.sessionId);
      } else {
        action = send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, event.sessionId);
      }
      action.catch(() => { routingFailed = true; });
    });

    async function open(path) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await send('Page.enable', {}, sessionId);
      await send('Page.addScriptToEvaluateOnNewDocument', { source: approvedFrontend }, sessionId);
      await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
      await send('Page.navigate', { url: FRONTEND_URL + path }, sessionId);
      return sessionId;
    }
    async function evaluate(tab, expression) {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true }, tab);
      if (result.exceptionDetails) throw new Error('Two-tab browser evaluation failed.');
      return result.result.value;
    }
    const exists = (tab, selector) => evaluate(tab, `Boolean(document.querySelector(${JSON.stringify(selector)}))`);
    const ready = (tab, selector) => waitFor(() => exists(tab, selector), selector);
    const click = (tab, selector) => evaluate(tab, `document.querySelector(${JSON.stringify(selector)}).click()`);
    const fill = (tab, selector, value) => evaluate(tab, `(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    const login = async (tab, value) => {
      await ready(tab, '[data-cy=sign-in-page]');
      await fill(tab, '[data-cy=user-input]', userName);
      await fill(tab, '[data-cy=pass-input]', value);
      await click(tab, '[data-cy=submit-btn]');
      await ready(tab, '[data-cy=my-profile]');
    };
    const change = async (tab, current, next) => {
      await click(tab, '[data-cy=profile-change-password]');
      await ready(tab, '#password-currentPassword');
      await fill(tab, '#password-currentPassword', current);
      await fill(tab, '#password-newPassword', next);
      await fill(tab, '#password-confirmation', next);
      await click(tab, '[data-cy=password-change-form] button[type=submit]');
    };

    stage = 'first tab sign-in';
    const first = await open('/session/sign-in');
    await login(first, password);
    stage = 'second tab hydration';
    const second = await open('/my-profile');
    await ready(second, '[data-cy=my-profile]');
    stage = 'password change and stale second tab';
    const changed = 'SyntheticTabs901';
    await change(first, password, changed);
    await ready(first, '[data-cy=password-changed]');
    await change(second, password, 'SyntheticStale902');
    await ready(second, '[data-cy=password-change-error]');
    assert.equal(mutations.filter(record => record.tab === second && record.status === 401).length, 1);
    assert.equal(mutations.filter(record => record.tab === second).length, 1);
    await send('Page.reload', {}, second);
    await ready(second, '[data-cy=sign-in-page]');
    assert.equal(await exists(second, '[data-cy=my-profile]'), false);

    stage = 'lost response after a committed write';
    await login(first, changed);
    dropResponse = true;
    const afterLoss = 'SyntheticAmbiguous903';
    await change(first, changed, afterLoss);
    await ready(first, '[data-cy=password-change-error]');
    assert.equal(dropResponse, false);
    assert.equal(mutations.filter(record => record.tab === first && record.status === 200).length, 2);
    assert.equal(await evaluate(first,
      'document.querySelector("[data-cy=password-change-form] button[type=submit]").disabled'), true);
    await click(first, '[data-cy=password-change-form] p[role=alert] + button');
    await ready(first, '[data-cy=sign-in-page]');
    await login(first, afterLoss);
    assert.equal(mutations.length, 3);
    assert.equal(routingFailed, false);
    console.log('Verified two real Chromium tabs and a lost response after a committed credential write.');
    await Promise.race([send('Browser.close').catch(() => {}), delay(1000)]);
  } catch {
    console.error(`Two-tab verification stopped during ${stage}.`);
    throw new Error('Two-tab browser verification failed.');
  } finally {
    socket?.close();
    if (child.exitCode === null) child.kill();
    await exit;
  }
}
