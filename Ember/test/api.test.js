const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtempSync, rmdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createApp } = require('../server');

async function fixture(t, filename = ':memory:') {
  const app = createApp(filename);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    app.locals.db.close();
  });
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const credentials = await (await fetch(url + '/demo-login')).json();
  const login = await fetch(url + '/payroll/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(credentials),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (route, method = 'GET', body) => {
    const response = await fetch(url + route, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const product = async id => (await call('/menu')).body.products.find(row => row.id === id);
  return { call, product, db: app.locals.db };
}

function checkout(items, overrides) {
  return { table_no: null, method: 'Pickup', items, ...overrides };
}

test('product CRUD, uniqueness, category join and foreign key deletion guard', async t => {
  const { call, product } = await fixture(t);
  const payload = {
    name: 'Demo Biscuit', description: 'Baked fresh.', category_id: 3,
    price: 125, stock: 7, image: 'cookie',
  };
  assert.equal((await call('/products', 'POST', { ...payload, category_id: 987 })).status, 400);
  assert.equal((await call('/products', 'POST', { ...payload, image: 'unknown' })).status, 400);
  const created = await call('/products', 'POST', payload);
  assert.equal(created.status, 201);
  const id = created.body.id;
  const menu = (await call('/menu')).body.products;
  assert.equal(menu[0].id, id);
  assert.equal(menu[1].name, 'Cappuccino');
  assert.equal((await product(id)).category, 'Bakery');
  assert.equal((await call('/products', 'POST', { ...payload, name: 'demo biscuit' })).status, 409);
  assert.equal((await call(`/products/${id}`, 'PUT', { ...payload, price: 145 })).body.price, 145);
  assert.equal((await call('/products/1', 'DELETE')).status, 409);
  assert.equal((await call(`/products/${id}`, 'DELETE')).status, 200);
  assert.equal(await product(id), undefined);
});

test('failed checkout rolls back earlier line and newly inserted customer', async t => {
  const { call, product, db } = await fixture(t);
  const stock = (await product(1)).stock;
  const count = (await call('/orders')).body.orders.length;
  const input = checkout([
    { product_id: 1, quantity: 2, price: 180 }, { product_id: 9, quantity: 1, price: 240 },
  ], { customer: 'QA Rollback', phone: '9876543201' });
  assert.equal((await call('/orders', 'POST', input)).status, 409);
  assert.equal((await product(1)).stock, stock);
  assert.equal((await call('/orders')).body.orders.length, count);
  assert.equal(db.prepare('SELECT 1 FROM customers WHERE phone = ?').get(input.phone), undefined);
  assert.equal((await call('/orders', 'POST', checkout([{ product_id: 1, quantity: 1, price: 1 }]))).status, 409);
  assert.equal((await call('/orders', 'POST', checkout([]))).status, 400);
});

test('pending sale reserves stock, cancellation restores stock once, and payment leaves stock unchanged', async t => {
  const { call, product, db } = await fixture(t);
  const stock = (await product(1)).stock;
  const initial = (await call('/dashboard')).body;
  const input = checkout([{ product_id: 1, quantity: 2, price: 180 }]);
  const pending = await call('/orders', 'POST', input);
  assert.equal(pending.status, 201);
  assert.equal(pending.body.status, 'Pending');
  assert.equal((await product(1)).stock, stock - 2);
  assert.equal((await call('/dashboard')).body.sales, initial.sales);
  const cancelRoute = '/orders/' + pending.body.id;
  assert.equal((await call(cancelRoute, 'PATCH', { status: 'Cancelled' })).body.status, 'Cancelled');
  assert.equal((await call(cancelRoute, 'PATCH', { status: 'Cancelled' })).status, 409);
  assert.equal((await product(1)).stock, stock);

  const next = await call('/orders', 'POST', input);
  const completeRoute = '/orders/' + next.body.id;
  const paid = await call(completeRoute, 'PATCH', { method: 'UPI' });
  assert.equal(paid.body.status, 'Completed');
  assert.equal(paid.body.total, 360);
  assert.equal((await product(1)).stock, stock - 2);
  assert.equal((await call(completeRoute, 'PATCH', { method: 'Cash' })).status, 409);
  const report = (await call('/dashboard')).body;
  assert.equal(report.sales, initial.sales + 360);
  assert.equal(report.orders, initial.orders + 1);
  assert.equal(report.days.length, 7);
  assert.equal(report.days.reduce((total, day) => total + day.sales, 0), report.sales);
  db.prepare('UPDATE products SET price = 200 WHERE id = 1').run();
  assert.equal((await call('/orders')).body.orders.find(order => order.id === next.body.id).total, 360);
});

test('repeat customer deduplicates and two simultaneous orders cannot oversell', async t => {
  const { call, product, db } = await fixture(t);
  const payload = checkout([{ product_id: 3, quantity: 3, price: 120 }], {
    customer: 'QA Repeat', phone: '9876543202', method: 'Card',
  });
  const outcomes = await Promise.all([
    call('/orders', 'POST', payload),
    call('/orders', 'POST', payload),
  ]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [201, 409]);
  assert.equal((await product(3)).stock, 2);
  const repeat = await call('/orders', 'POST', { ...payload, items: [{ product_id: 1, quantity: 1 }] });
  assert.equal(repeat.status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM customers WHERE phone = ?').get(payload.phone).count, 1);
});

test('empty reporting window returns seven zero days and empty ranking', async t => {
  const { call, db } = await fixture(t);
  db.exec("UPDATE payments SET paid_at = '2000-01-01T12:00:00'");
  const report = (await call('/dashboard')).body;
  assert.equal(report.sales, 0);
  assert.equal(report.orders, 0);
  assert.equal(report.customers, 0);
  assert.equal(report.days.length, 7);
  assert.ok(report.days.every(day => day.sales === 0));
  assert.deepEqual(report.top, []);
});

test('file-backed database preserves product edits without duplicating seed data', async () => {
  const dirname = mkdtempSync(path.join(tmpdir(), 'ember-test-'));
  const filename = path.join(dirname, 'database.db');
  try {
    const first = createApp(filename).locals.db;
    const initial = first.prepare('SELECT COUNT(*) AS count FROM orders').get().count;
    first.exec('UPDATE products SET stock = 13 WHERE id = 1');
    first.close();
    const reopened = createApp(filename).locals.db;
    try {
      assert.equal(reopened.prepare('SELECT stock FROM products WHERE id = 1').get().stock, 13);
      assert.equal(reopened.prepare('SELECT COUNT(*) AS count FROM orders').get().count, initial);
      assert.deepEqual(reopened.prepare('PRAGMA foreign_key_check').all(), []);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(path.join(dirname, 'database.db'), { force: true });
    rmdirSync(dirname);
  }
});
