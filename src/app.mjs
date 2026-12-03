import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';

const stylesheet = fileURLToPath(new URL('./styles.css', import.meta.url));
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function page(title, content) {
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body><main>${content}</main></body>
</html>`;
}

function field(label, id, value, message, attributes = '') {
  return `<div class="field">
    <label for="${id}">${label}</label>
    <input id="${id}" name="${id}" value="${escapeHtml(value)}" ${attributes}
      ${message ? `aria-invalid="true" aria-describedby="${id}-error"` : ''}>
    ${message ? `<p class="error" id="${id}-error">${message}</p>` : ''}
  </div>`;
}

function form({ item, editing = false, errors = {} }) {
  const action = editing ? `/items/${item.id}` : '/items';
  return `<section class="form-panel" aria-labelledby="form-title">
    <h2 id="form-title">${editing ? 'Данные позиции' : 'Новая позиция'}</h2>
    <form method="post" action="${action}">
      ${field('Название', 'name', item.name, errors.name, 'required')}
      ${field('Количество', 'quantity', item.quantity, errors.quantity, 'inputmode="numeric" required')}
      ${editing ? `<label class="checkbox">
        <input type="checkbox" name="purchased" ${item.purchased ? 'checked' : ''}> Куплено
      </label>` : ''}
      <button type="submit">${editing ? 'Сохранить' : 'Добавить'}</button>
    </form>
  </section>`;
}

function listPage(items, item = { name: '', quantity: 1 }, errors) {
  const rows = items.map(({ id, name, quantity, purchased }) => `<li>
    <div class="item-name"><a href="/items/${id}">${escapeHtml(name)}</a>
      <span class="quantity">${escapeHtml(quantity)} шт.</span></div>
    <span class="status${purchased ? ' purchased' : ''}">${purchased ? 'Куплено' : 'Нужно купить'}</span>
  </li>`).join('');
  return page('Список покупок', `<header><h1>Список покупок</h1></header>
    <div class="layout">
      <section class="list-panel" aria-labelledby="list-title">
        <h2 id="list-title">Позиции</h2>
        ${items.length ? `<ul class="items">${rows}</ul>` : '<p class="empty">Список пуст. Добавьте первую позицию.</p>'}
      </section>
      ${form({ item, errors })}
    </div>`);
}

function editPage(item, errors) {
  return page('Редактирование позиции · Список покупок', `<header>
    <a class="back" href="/">← К списку покупок</a>
    <h1>Редактирование позиции</h1>
  </header>
  <div class="edit-panel">${form({ item, editing: true, errors })}</div>`);
}

function messagePage(title, message) {
  return page(`${title} · Список покупок`, `<header><h1>${title}</h1></header>
    <p>${message}</p><p><a href="/">К списку покупок</a></p>`);
}

function parseForm(body = {}) {
  const enteredName = typeof body.name === 'string' ? body.name : '';
  const enteredQuantity = typeof body.quantity === 'string' ? body.quantity : '';
  const name = enteredName.trim();
  const quantity = Number(enteredQuantity);
  const purchased = body.purchased === 'on';
  const errors = {};

  if (!name) errors.name = 'Введите название.';
  else if ([...name].length > 120) errors.name = 'Название должно содержать не более 120 символов.';
  else if (/\p{Cc}/u.test(name)) errors.name = 'Введите название без управляющих символов.';

  if (!/^\d{1,2}$/.test(enteredQuantity) || quantity < 1) {
    errors.quantity = 'Введите целое число от 1 до 99.';
  }

  return {
    values: { name, quantity, purchased },
    submitted: { name: enteredName, quantity: enteredQuantity, purchased },
    errors,
  };
}

function itemId(value) {
  const id = Number(value);
  return /^\d+$/.test(value) && id > 0 && id <= 2147483647 ? id : null;
}

function notFound(res) {
  return res.status(404).send(messagePage('Страница не найдена', 'Проверьте адрес или вернитесь к списку.'));
}

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export function createApp({ repository, access }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });

  app.get('/healthz', (_req, res) => res.type('text').send('ok'));

  if (access) {
    const { username, password } = access;
    if (!username || !password || username.includes(':')) throw new Error('Invalid HTTP Basic credentials configuration');
    const expected = digest(Buffer.from(`${username}:${password}`, 'utf8').toString('base64'));

    app.use((req, res, next) => {
      const encoded = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(req.get('authorization') ?? '')?.[1];
      if (encoded && timingSafeEqual(digest(encoded), expected)) return next();
      return res.set('WWW-Authenticate', 'Basic realm="Shopping list", charset="UTF-8"')
        .status(401).send(messagePage('Требуется вход', 'Введите данные доступа к списку покупок.'));
    });
  }

  app.get('/styles.css', (_req, res) => res.sendFile(stylesheet));

  const parseBody = express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 12 });
  function checkFormOrigin(req, res, next) {
    const origin = req.get('origin');
    const site = req.get('sec-fetch-site');
    if (site === 'cross-site' || site === 'same-site' ||
        (origin && !['http://', 'https://'].some((scheme) => origin === scheme + req.get('host')))) {
      return res.status(403).send(messagePage('Отправка формы отклонена', 'Откройте список и повторите действие.'));
    }
    return next();
  }

  app.get('/', async (_req, res) => res.send(listPage(await repository.list())));

  app.post('/items', checkFormOrigin, parseBody, async (req, res) => {
    const { submitted, values, errors } = parseForm(req.body);
    if (Object.keys(errors).length) {
      return res.status(400).send(listPage(await repository.list(), submitted, errors));
    }
    const { id } = await repository.create({ name: values.name, quantity: values.quantity });
    return res.redirect(303, `/items/${id}`);
  });

  app.get('/items/:id', async (req, res) => {
    const id = itemId(req.params.id);
    const item = id && await repository.get(id);
    return item ? res.send(editPage(item)) : notFound(res);
  });

  app.post('/items/:id', checkFormOrigin, parseBody, async (req, res) => {
    const id = itemId(req.params.id);
    if (!id) return notFound(res);
    const { submitted, values, errors } = parseForm(req.body);
    if (Object.keys(errors).length) {
      if (!(await repository.get(id))) return notFound(res);
      return res.status(400).send(editPage({ id, ...submitted }, errors));
    }
    const item = await repository.update(id, values);
    return item ? res.redirect(303, `/items/${id}`) : notFound(res);
  });

  app.use((_req, res) => notFound(res));
  app.use((error, _req, res, _next) => {
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).send(messagePage('Некорректный запрос', 'Проверьте данные и повторите действие.'));
    }
    return res.status(500).send(messagePage('Список временно недоступен', 'Повторите действие позже.'));
  });
  return app;
}
