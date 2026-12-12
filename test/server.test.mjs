import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

const payload = { mode: 't', topic: 'Бег', goal: 'Вирусный охват' };
async function fixture(t, options) {
  const server = createApp(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;
  const generate = (body = payload, headers = {}) => fetch(url + '/api/generate', {
    method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  return { url, generate };
}

test('demo works without network; static allowlist hides server, env and Git', async t => {
  const { url, generate } = await fixture(t, { fetchImpl: () => { throw new Error('Network forbidden'); } });
  assert.equal((await generate()).status, 200);
  for (const path of ['/.env', '/server.mjs', '/.git/config', '/package.json', '/%2e%2e/server.mjs']) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  const page = await fetch(url);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self';/);
  assert.doesNotMatch(await page.text(), /onclick=|API_KEY|<script>/);
});

test('rejects foreign origins, spoofed hosts, invalid data, non-JSON and oversized bodies', async t => {
  const { url, generate } = await fixture(t);
  assert.equal((await generate(payload, { Origin: 'https://evil.example' })).status, 403);
  const spoofed = await new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Host: 'evil.example' } }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
  });
  assert.equal(spoofed, 403);
  assert.equal((await generate(payload, { Origin: '' })).status, 403);
  assert.equal((await generate(payload, { 'Content-Type': 'text/plain' })).status, 415);
  for (const body of [null, {}, { ...payload, mode: 'x' }, { ...payload, topic: ' ' }, { ...payload, topic: 'a'.repeat(2001) }, { ...payload, goal: 'other' }]) {
    assert.equal((await generate(body)).status, 400);
  }
  assert.equal((await generate({ ...payload, topic: 'a'.repeat(17000) })).status, 413);
  const bad = await fetch(url + '/api/generate', { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(bad.status, 400);
});

test('server quota cannot be bypassed by browser plan; resets next UTC day', async t => {
  let date = new Date('2026-12-12T12:00:00Z');
  const { generate } = await fixture(t, { now: () => date });
  for (let i = 0; i < 5; i++) assert.equal((await generate({ ...payload, sf_pro: '1' })).status, 200);
  assert.equal((await generate()).status, 429);
  date = new Date('2026-12-13T12:00:00Z');
  assert.equal((await generate()).status, 200);
});

test('only server sends key; provider errors are hidden and attempts counted', async t => {
  const key = 'fake-test-credential';
  let calls = 0;
  const { generate } = await fixture(t, { demo: false, apiKey: key, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.vsegpt.ru/v1/chat/completions');
    assert.equal(options.headers.Authorization, `Bearer ${key}`);
    const body = JSON.parse(options.body);
    assert.equal(body.max_tokens, 800);
    assert.equal(body.model, 'openai/gpt-4o-mini');
    assert.ok(options.signal);
    return new Response(key, { status: 401 });
  } });
  for (let i = 0; i < 5; i++) {
    const response = await generate({ ...payload, model: 'expensive-model' });
    assert.equal(response.status, 502);
    assert.ok(!(await response.text()).includes(key));
  }
  assert.equal((await generate()).status, 429);
  assert.equal(calls, 5);
});

test('valid model output, empty output, network failure and missing key', async t => {
  for (const result of ['ok', 'empty', 'network']) {
    const { generate } = await fixture(t, { demo: false, apiKey: 'fake', fetchImpl: async () => {
      if (result === 'network') throw new Error('private upstream details');
      return Response.json({ choices: [{ message: { content: result === 'ok' ? 'Сценарий' : '' } }] });
    } });
    const response = await generate();
    assert.equal(response.status, result === 'ok' ? 200 : 502);
    if (result === 'ok') assert.equal((await response.json()).text, 'Сценарий');
  }
  const { generate } = await fixture(t, { demo: false });
  assert.equal((await generate()).status, 503);
});

test('concurrent requests cannot spend in parallel', async t => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const { generate } = await fixture(t, { demo: false, apiKey: 'fake', fetchImpl: async () => {
    started(); await pending;
    return Response.json({ choices: [{ message: { content: 'ok' } }] });
  } });
  const first = generate();
  await ready;
  const second = await generate();
  release();
  assert.equal(second.status, 429);
  assert.equal((await first).status, 200);
});
