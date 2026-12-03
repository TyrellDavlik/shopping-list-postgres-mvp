import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { openPool } from '../src/database.mjs';

async function startApp(databaseUrl) {
  const child = spawn(process.execPath, ['src/server.mjs'], {
    env: { ...process.env, DATABASE_URL: databaseUrl, PORT: '0', HOST: '127.0.0.1',
      NODE_ENV: 'test', ACCESS_USER: '', ACCESS_PASSWORD: '' },
  });
  const exited = once(child, 'exit');
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error('Истекло время запуска приложения.'));
    }, 10000);
    child.stdout.on('data', (chunk) => {
      const address = /http:\/\/127\.0\.0\.1:\d+/.exec(chunk.toString());
      if (address) { clearTimeout(timeout); resolve(address[0]); }
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Приложение завершилось при запуске, код ${code}.`));
    });
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
  });
  return {
    url,
    async close() {
      child.kill();
      await exited;
    },
  };
}

function submit(url, fields) {
  return fetch(url, { method: 'POST', redirect: 'manual', body: new URLSearchParams(fields) });
}

test('runs real migrations and preserves the edited item after restarting the app process', { timeout: 25000 }, async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  assert.ok(databaseUrl, 'Укажите TEST_DATABASE_URL для отдельной учебной БД автотестов.');
  assert.notEqual(new URL(databaseUrl).pathname, process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname,
    'Используйте отдельную БД автотестов.');
  let app;
  let id;
  try {
    app = await startApp(databaseUrl);
    const suffix = randomUUID().slice(0, 8);
    const created = await submit(app.url + '/items', { name: `Яблоки ${suffix}`, quantity: '2' });
    assert.equal(created.status, 303);
    const path = created.headers.get('location');
    assert.match(path, /^\/items\/\d+$/);
    id = Number(path.split('/').at(-1));
    const name = `Груши ${suffix}`;
    const saved = await submit(app.url + path, { name, quantity: '3', purchased: 'on' });
    assert.equal(saved.status, 303);
    assert.equal(saved.headers.get('location'), path);
    await app.close();
    app = await startApp(databaseUrl);
    const response = await fetch(app.url + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(`value="${name}"`));
    assert.match(html, /value="3"/);
    assert.match(html, /name="purchased" checked/);
  } finally {
    await app?.close();
    if (id) {
      const pool = openPool(databaseUrl);
      try { await pool.query('DELETE FROM public.shopping_items WHERE id = $1', [id]); }
      finally { await pool.end(); }
    }
  }
});
