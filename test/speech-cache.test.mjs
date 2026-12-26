import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { test } from 'node:test';

const executablePath = process.env.CHROMIUM_PATH;

test('cloud playback reuses local audio across stop, reload and setting changes', {
  skip: !executablePath && 'Set CHROMIUM_PATH to run the browser test',
}, async t => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const server = spawn(process.execPath, ['server.mjs'], {
    env: {
      PORT: '0', VOICE_PASSWORD: 'test', VOICE_SESSION_DB: ':memory:',
      OPENAI_API_KEY: 'mock', ELEVENLABS_API_KEY: 'mock', ELEVENLABS_MANDARIN_VOICE_ID: 'mock',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => server.kill());
  const { value } = await server.stdout[Symbol.asyncIterator]().next();
  const origin = String(value).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const mp3 = execFileSync('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono', '-t', '5', '-f', 'mp3', 'pipe:1',
  ]);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const calls = [];
  await page.route('**/api/speech', route => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ contentType: 'audio/mpeg', body: mp3 });
  });
  async function play(expectedCalls) {
    await page.click('#play');
    await page.waitForSelector('body[data-playing="true"]');
    assert.equal(calls.length, expectedCalls);
    assert.equal(await page.isVisible('#download'), true);
  }
  async function reload(engine) {
    await page.reload();
    await page.waitForFunction(name => document.querySelector('#engine').value === name, engine);
  }

  async function login() {
    await page.fill('#site-password', 'test');
    await page.click('.login-card .primary');
    await page.waitForSelector('#openai-option:enabled', { state: 'attached' });
  }
  await page.goto(origin);
  await login();
  await page.fill('#text', '  Hello  ');
  await page.click('summary');
  await page.selectOption('#engine', 'openai');
  await page.selectOption('#voice', 'nova');
  await page.press('#speed', 'ArrowRight');
  await play(1);
  assert.deepEqual(calls[0], { text: 'Hello', engine: 'openai', voice: 'nova', speed: 1.1 });
  await page.click('#stop');
  await play(1);
  await page.click('#stop');
  await reload('openai');
  assert.equal(await page.inputValue('#text'), '  Hello  ');
  assert.equal(await page.inputValue('#voice'), 'nova');
  assert.equal(await page.inputValue('#speed'), '1.1');
  await play(1);
  assert.match(await page.textContent('#status-detail'), /本地重播/);

  await page.evaluate(() => { document.querySelector('#audio').currentTime = 4.95; });
  await page.getByText('朗读完成').waitFor();
  await play(1);
  await page.fill('#text', 'Changed');
  await play(2);
  await page.fill('#text', 'Hello');
  await play(2);
  await page.locator('details').evaluate(el => { el.open = true; });
  await page.press('#speed', 'ArrowLeft');
  await play(3);
  await page.selectOption('#voice', 'marin');
  await play(4);
  await page.selectOption('#engine', 'elevenlabs');
  await play(5);
  await page.fill('#text', '你好');
  await play(6);
  await reload('elevenlabs');
  await play(6);
  assert.match(await page.textContent('#status-detail'), /本地重播/);

  await page.locator('details').evaluate(el => { el.open = true; });
  page.once('dialog', dialog => dialog.accept());
  await page.click('#clear-cache');
  await page.getByText(/语音缓存已清除/).waitFor();
  await play(7);

  await page.click('#logout button');
  await login();
  assert.equal(await page.inputValue('#text'), '');
  await page.fill('#text', '你好');
  await play(8);

  // Stop during lookup must not send a late generation request.
  await page.fill('#text', 'Cancel');
  await page.evaluate(() => {
    document.querySelector('#play').click();
    document.querySelector('#stop').click();
  });
  await page.getByText('已停止').waitFor();
  await page.fill('#text', '你好');
  await play(8);

  // A browser that blocks IndexedDB can still replay the in-memory recording.
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { value: undefined }));
  await reload('elevenlabs');
  await play(9);
  assert.match(await page.textContent('#status-detail'), /未能缓存/);
  await page.click('#stop');
  await play(9);
});
