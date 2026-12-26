import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPasswordAccess } from '../auth.mjs';

const password = 'test-only-拾声';
async function start(t, options = {}) {
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { PORT: '0', VOICE_PASSWORD: password, VOICE_SESSION_DB: ':memory:', ...options },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  });
  for await (const chunk of child.stdout) {
    const address = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (address) return address;
  }
  throw new Error('Server failed to start');
}

function login(origin, fields, headers = {}) {
  return fetch(origin + '/?text=demo', {
    method: 'POST', redirect: 'manual', headers: { origin, ...headers },
    body: new URLSearchParams(fields),
  });
}

test('anonymous visitors see the form and cannot access either API', async t => {
  const origin = await start(t);
  const page = await fetch(origin);
  assert.match(await page.text(), /type="password"/);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(origin + '/api/config')).status, 401);
  assert.equal((await fetch(origin + '/api/speech', { method: 'POST' })).status, 401);
  assert.equal((await login(origin, { password }, { origin: 'https://example.org' })).status, 403);
  const wrong = await login(origin, { password: 'wrong' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.match(await wrong.text(), /密码不正确/);
  const authorization = 'Basic ' + Buffer.from('voice:' + password).toString('base64');
  assert.equal((await fetch(origin + '/api/config', { headers: { authorization } })).status, 200);
});

test('login preserves the query, logout revokes just this device and rejects cross-site requests', async t => {
  const origin = await start(t);
  const reply = await login(origin, { password });
  assert.equal(reply.status, 303);
  assert.equal(reply.headers.get('location'), '/?text=demo');
  const value = reply.headers.get('set-cookie');
  assert.match(value, /HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(value, /Max-Age/);
  const cookie = value.split(';')[0];
  const other = await login(origin, { password, remember: 'on' });
  assert.match(other.headers.get('set-cookie'), /Max-Age=7776000/);
  const second = other.headers.get('set-cookie').split(';')[0];
  const config = async cookie => (await fetch(origin + '/api/config', { headers: { cookie } })).status;
  const home = await fetch(origin, { headers: { cookie } });
  assert.match(await home.text(), /id="logout" method="post"/);
  assert.equal(await config(cookie + 'x'), 401);
  const logout = site => fetch(origin + '/logout', {
    method: 'POST', redirect: 'manual', headers: { cookie, origin: site },
  });
  assert.equal((await fetch(origin + '/logout')).status, 405);
  assert.equal((await logout('https://example.org')).status, 403);
  assert.equal(await config(cookie), 200);
  const out = await logout(origin);
  assert.equal(out.status, 303);
  assert.equal(out.headers.get('location'), '/');
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal(await config(cookie), 401);
  assert.equal(await config(second), 200);
});

test('sessions survive a restart, expire on time and are bound to the site password', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'voice-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'sessions.sqlite');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const first = createPasswordAccess(password, file);
  const session = first.sessionCookie(true, false).split(';')[0];
  const saved = first.sessionCookie(true, true);
  assert.match(saved, /; Secure/);
  const cookie = saved.split(';')[0];
  assert.equal(createPasswordAccess('changed', file).hasSession(cookie), false);
  const next = createPasswordAccess(password, file);
  assert.ok(next.hasSession(session));
  t.mock.timers.tick(12 * 3600 * 1000);
  assert.equal(next.hasSession(session), false);
  assert.ok(next.hasSession(cookie));
  t.mock.timers.tick(90 * 86400 * 1000);
  assert.equal(next.hasSession(cookie), false);
});

test('repeated failed attempts are throttled', () => {
  const access = createPasswordAccess(password, ':memory:');
  for (let i = 0; i < 10; i++) assert.equal(access.checkPassword('wrong'), 'invalid');
  assert.equal(access.checkPassword('wrong'), 'limited');
});

test('local access without a password hides logout', async t => {
  const origin = await start(t, { VOICE_PASSWORD: '' });
  const page = await fetch(origin);
  assert.match(await page.text(), /id="logout" hidden/);
});

test('cache profiles change only for the affected models and voice aliases', async t => {
  async function profiles(options) {
    const origin = await start(t, { VOICE_PASSWORD: '', ...options });
    const config = await (await fetch(origin + '/api/config')).json();
    assert.doesNotMatch(JSON.stringify(config), /private-/);
    return config.speechProfiles;
  }
  const initial = await profiles({});
  const changed = await profiles({
    OPENAI_TTS_MODEL: 'private-model',
    ELEVENLABS_MANDARIN_VOICE_ID: 'private-mandarin',
    ELEVENLABS_VOICE_ID: 'private-voice',
  });
  assert.notEqual(changed.openai, initial.openai);
  assert.notEqual(changed.mandarin, initial.mandarin);
  assert.notEqual(changed.default, initial.default);
  assert.equal(changed.george, initial.george);
  assert.deepEqual(await profiles({ OPENAI_API_KEY: 'private-key' }), initial);
});
