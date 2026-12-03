import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.mjs';

async function serve(t, options = {}) {
  const items = new Map();
  const repository = {
    list: async () => [...items.values()],
    get: async (id) => items.get(id),
    create: async (values) => {
      const id = items.size + 1;
      const item = { id, ...values, purchased: false };
      items.set(id, item);
      return item;
    },
    update: async (id, values) => {
      if (!items.has(id)) return null;
      const item = { id, ...values };
      items.set(id, item);
      return item;
    },
  };

  const server = createApp({ repository, ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

function submit(base, path, data, headers) {
  return fetch(base + path, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams(data),
    headers,
  });
}

test('shows the empty state, creates a position, and edits it under the same ID', async (t) => {
  const base = await serve(t);
  let response = await fetch(base);
  assert.equal(response.status, 200);
  const empty = await response.text();
  assert.match(empty, /Список пуст/);
  assert.match(empty, /action="\/items"/);

  response = await submit(base, '/items', { name: ' Морковь ', quantity: '2' });
  assert.equal(response.status, 303);
  const path = response.headers.get('location');
  assert.match(path, /^\/items\/\d+$/);
  const list = await (await fetch(base)).text();
  assert.ok(list.includes(`<a href="${path}">Морковь</a>`));
  assert.match(list, /2 шт\./);
  assert.match(list, /Нужно купить/);
  const edit = await (await fetch(base + path)).text();
  assert.match(edit, /value="Морковь"/);
  assert.doesNotMatch(edit, /name="purchased" checked/);

  response = await submit(base, path, { name: 'Морковь & свёкла', quantity: '3', purchased: 'on' });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), path);
  const updatedList = await (await fetch(base)).text();
  assert.ok(updatedList.includes(`<a href="${path}">Морковь &amp; свёкла</a>`));
  assert.match(updatedList, /3 шт\./);
  assert.match(updatedList, />Куплено</);
  assert.match(await (await fetch(base + path)).text(), /name="purchased" checked/);

  response = await submit(base, path, { name: 'Морковь', quantity: '1' });
  assert.equal(response.status, 303);
  assert.doesNotMatch(await (await fetch(base + path)).text(), /name="purchased" checked/);
});

test('rejects invalid form data with HTTP 400 and preserves the existing position', async (t) => {
  const base = await serve(t);
  const cases = [
    [{ name: '  ', quantity: '1' }, /Введите название/],
    [{ name: 'а'.repeat(121), quantity: '1' }, /не более 120 символов/],
    [{ name: 'Морковь', quantity: '1.5' }, /целое число от 1 до 99/],
    [{ name: 'Морковь', quantity: '0' }, /целое число от 1 до 99/],
    [{ name: 'Морковь', quantity: '100' }, /целое число от 1 до 99/],
    [[['name', 'Морковь'], ['name', 'Свёкла'], ['quantity', '1']], /Введите название/],
  ];
  for (const [fields, message] of cases) {
    const response = await submit(base, '/items', fields);
    assert.equal(response.status, 400);
    const html = await response.text();
    assert.match(html, message);
    assert.match(html, /aria-invalid="true"/);
  }
  assert.match(await (await fetch(base)).text(), /Список пуст/);

  const created = await submit(base, '/items', { name: 'Морковь', quantity: '99' });
  assert.equal(created.status, 303);
  const path = created.headers.get('location');
  const rejected = await submit(base, path, { name: 'Свёкла', quantity: '-1', purchased: 'on' });
  assert.equal(rejected.status, 400);
  const saved = await (await fetch(base + path)).text();
  assert.match(saved, /value="Морковь"/);
  assert.match(saved, /value="99"/);
  assert.doesNotMatch(saved, /name="purchased" checked/);
});

test('returns HTTP 404 for an unknown position on GET and POST', async (t) => {
  const base = await serve(t);
  for (const path of ['/items/999', '/items/fish', '/items/2147483648']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 404);
    assert.match(await response.text(), /Страница не найдена/);
    const submitted = await submit(base, path, { name: 'Морковь', quantity: '1' });
    assert.equal(submitted.status, 404);
    await submitted.text();
  }
});

test('protects application pages and updates with Basic auth while health check remains available', async (t) => {
  const access = { username: 'test-user', password: 'test-password' };
  const base = await serve(t, { access });
  const health = await fetch(base + '/healthz');
  assert.equal(health.status, 200);
  assert.equal(await health.text(), 'ok');

  const denied = await fetch(base);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get('www-authenticate'), /^Basic /);
  await denied.text();
  const writeDenied = await submit(base, '/items', { name: 'Морковь', quantity: '1' });
  assert.equal(writeDenied.status, 401);
  await writeDenied.text();

  const authorization = `Basic ${Buffer.from(`${access.username}:${access.password}`).toString('base64')}`;
  const allowed = await fetch(base, { headers: { authorization } });
  assert.equal(allowed.status, 200);
  assert.match(await allowed.text(), /Список пуст/);

  const crossSite = await submit(base, '/items', { name: 'Морковь', quantity: '1' }, {
    authorization, origin: 'https://other.example',
  });
  assert.equal(crossSite.status, 403);
  await crossSite.text();
  const sameSite = await submit(base, '/items', { name: 'Морковь', quantity: '1' }, {
    authorization, origin: base,
  });
  assert.equal(sameSite.status, 303);
  await sameSite.text();
});
