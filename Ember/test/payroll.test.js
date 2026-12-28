const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const test = require('node:test');
const { createApp } = require('../server');

async function fixture(t) {
  const app = createApp(':memory:');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    app.locals.db.close();
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const send = (method, route, body, cookie) => fetch(url + route, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const post = (...args) => send('POST', ...args);
  const get = (route, cookie) => fetch(url + route, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
  });
  const login = async () => {
    const issued = await get('/api/demo-login');
    assert.equal(issued.headers.get('cache-control'), 'no-store');
    const credentials = await issued.json();
    assert.equal(credentials.username, 'owner');
    const response = await post('/api/payroll/unlock', credentials);
    assert.equal(response.status, 200);
    const header = response.headers.get('set-cookie');
    assert.match(header, /Path=\//);
    assert.match(header, /HttpOnly/);
    assert.match(header, /SameSite=Strict/);
    assert.match(header, /Max-Age=900/);
    return { credentials, cookie: header.split(';')[0] };
  };
  return { get, post, send, login, url, db: app.locals.db };
}

test('active payroll totals use current salaries once, exclude former staff and handle an empty roster', async t => {
  const { get, post, send, login } = await fixture(t);
  const { cookie } = await login();
  const roster = async () => (await get('/api/payroll', cookie)).json();
  const check = async (active_count, monthly_paise) => {
    assert.deepEqual((await roster()).summary, { active_count, monthly_paise });
  };
  await check(5, 12450000);
  const person = { name:'Neha Rao', role:'Barista', joined_on:'2026-01-01', salary_paise:2450050 };
  const { id } = await (await post('/api/payroll', person, cookie)).json();
  await check(6, 14900050);
  const raise = { type:'percent', value:10, expected_paise:person.salary_paise };
  assert.equal((await post('/api/payroll/' + id + '/raise', raise, cookie)).status, 200);
  await check(6, 15145055);
  for (const expected of (await roster()).employees) {
    assert.equal((await send('DELETE', '/api/payroll/' + expected.id, { expected }, cookie)).status, 200);
  }
  await check(0, 0);
  const expected = (await roster()).former.find(employee => employee.id === id);
  assert.equal((await post('/api/payroll/' + id + '/restore', { expected }, cookie)).status, 200);
  await check(1, 2695055);
});

test('staff can add an employee with exact starting pay, then audit a raise', async t => {
  const { get, post, login } = await fixture(t);
  const person = { name:'  Meera Roy  ', role:' Barista ', joined_on:'2024-02-29', salary_paise:2450050 };
  assert.equal((await post('/api/payroll', person)).status, 401);
  const { cookie } = await login();
  const revision = async () => (await (await get('/api/changes')).json()).revision;
  const before = await revision();
  for (const invalid of [
    { name:'   ' }, { name:42 }, { role:'a'.repeat(81) }, { role:'' },
    { joined_on:'2025-02-29' }, { joined_on:'2026-04-31' }, { joined_on:'yesterday' },
    { salary_paise:0 }, { salary_paise:1.5 }, { salary_paise:1000000001 }
  ]) {
    assert.equal((await post('/api/payroll', { ...person, ...invalid }, cookie)).status, 400);
  }
  assert.equal(await revision(), before);
  const response = await post('/api/payroll', person, cookie);
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.ok(Number.isSafeInteger(id));
  assert.notEqual(await revision(), before);
  const roster = async () => (await get('/api/payroll', cookie)).json();
  const data = await roster();
  assert.deepEqual(data.employees.find(row => row.id === id), { ...person, id, name:'Meera Roy', role:'Barista' });
  assert.equal(data.history.length, 0);
  const raise = { type:'percent', value:10, expected_paise:person.salary_paise };
  assert.equal((await post('/api/payroll/' + id + '/raise', raise, cookie)).status, 200);
  const updated = await roster();
  assert.equal(updated.history[0].employee_id, id);
  assert.equal(updated.history[0].new_paise, 2695055);
});

test('employees can be edited, removed from the active roster and restored with salary history intact', async t => {
  const { get, post, send, login } = await fixture(t);
  const { cookie } = await login();
  const roster = async () => (await get('/api/payroll', cookie)).json();
  const route = '/api/payroll/1';
  assert.equal((await post(route + '/raise', { type:'percent', value:10, expected_paise:3000000 }, cookie)).status, 200);
  const initial = await roster();
  const original = initial.employees.find(row => row.id === 1);
  const details = { name:'Sana Mehta', role:'Shop Manager', joined_on:'2024-02-29' };
  const edit = { ...details, expected:original };
  for (const [method, path, body] of [
    ['PUT', route, edit], ['DELETE', route, { expected:original }],
    ['POST', route + '/restore', { expected:original }],
  ]) {
    assert.equal((await send(method, path, body)).status, 401);
  }
  assert.equal((await send('PUT', route, details, cookie)).status, 400);
  assert.equal((await send('PUT', route, { ...edit, joined_on:'2025-02-29' }, cookie)).status, 400);
  assert.equal((await send('PUT', route, { ...edit, salary_paise:3500000 }, cookie)).status, 400);
  assert.equal((await send('PUT', route, edit, cookie)).status, 200);
  const changed = await roster();
  const edited = changed.employees.find(row => row.id === 1);
  assert.deepEqual(edited, { ...original, ...details });
  assert.equal((await send('PUT', route, edit, cookie)).status, 409);
  assert.equal((await send('DELETE', route, { expected:original }, cookie)).status, 409);
  assert.equal((await send('DELETE', route, { expected:edited }, cookie)).status, 200);
  const removed = await roster();
  assert.equal(removed.employees.some(row => row.id === 1), false);
  const former = removed.former.find(row => row.id === 1);
  assert.ok(former.archived_at);
  assert.deepEqual(former, { ...edited, archived_at:former.archived_at });
  const raise = await post(route + '/raise', { type:'amount', value:1, expected_paise:edited.salary_paise }, cookie);
  assert.ok([404, 409].includes(raise.status));
  const repeat = await send('DELETE', route, { expected:edited }, cookie);
  assert.ok([404, 409].includes(repeat.status));
  assert.equal((await post(route + '/restore', { expected:former }, cookie)).status, 200);
  const restored = await roster();
  assert.deepEqual(restored.employees.find(row => row.id === 1), edited);
  assert.equal(restored.former.some(row => row.id === 1), false);
  for (const record of [changed, removed, restored]) {
    assert.deepEqual(record.history.map(({ name, ...entry }) => entry),
      initial.history.map(({ name, ...entry }) => entry));
  }
});

test('visitors can order unpaid pickups without receiving staff access or private details', async t => {
  const { get, post, db } = await fixture(t);
  for (const path of ['/', '/index.html', '/shop.js', '/shop.css', '/api/menu']) {
    assert.equal((await get(path)).status, 200, path);
  }
  const pickup = { customer: 'Visitor', method: 'Pickup', items: [{ product_id: 1, quantity: 2, price: 180 }] };
  for (const invalid of [{method:'Cash'}, {table_no:2}, {customer:''}]) {
    assert.equal((await post('/api/pickup', {...pickup, ...invalid})).status, 400);
  }
  assert.equal((await post('/api/orders', pickup)).status, 401);
  const response = await post('/api/pickup', pickup);
  assert.equal(response.status, 201);
  const receipt = await response.json();
  assert.equal(receipt.total, 360);
  assert.equal(receipt.status, 'Pending');
  assert.equal(receipt.customer, undefined);
  assert.equal(receipt.phone, undefined);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=1').get().stock, 40);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payments WHERE order_id=?').get(receipt.id).n, 0);
  assert.equal((await post('/api/products', {})).status, 401);
  for (const path of ['/api/orders','/api/dashboard','/api/session','/api/payroll']) {
    assert.equal((await get(path)).status, 401, path);
  }
});

test('login guards staff routes, credentials can only be used once, and logout revokes access', async t => {
  const { get, post, login, url } = await fixture(t);
  assert.equal((await get('/api/session')).status, 401);
  assert.equal((await get('/api/dashboard')).status, 401);
  for (const page of ['/admin.html', '/pos.html']) {
    const response = await get(page);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/login.html?next=' + encodeURIComponent(page));
  }
  assert.equal((await get('/api/payroll')).status, 401);

  const status = await new Promise((resolve, reject) => {
    http.get(url + '/api/demo-login', { headers: { Host: 'external.example' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(status, 403);
  assert.equal((await post('/api/payroll/unlock', { username: 'owner', password: 'invalid' })).status, 401);
  const { credentials, cookie } = await login();
  assert.equal((await post('/api/payroll/unlock', credentials)).status, 401);
  const menu = await get('/api/menu', cookie);
  assert.equal(menu.status, 200);
  assert.match(menu.headers.get('set-cookie'), /Max-Age=900/);
  const unlocked = await (await get('/api/payroll', cookie)).json();
  assert.equal(unlocked.unlocked, true);
  assert.equal(unlocked.employees[0].salary_paise, 3_000_000);
  assert.equal((await post('/api/payroll/lock', {}, cookie)).status, 200);
  assert.equal((await get('/api/session', cookie)).status, 401);
});

test('demo credentials expire after five minutes and active sessions roll forward', async t => {
  const { get, post, login } = await fixture(t);
  const minute = 60 * 1000;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const expired = await (await get('/api/demo-login')).json();
  now += 5 * minute;
  assert.equal((await post('/api/payroll/unlock', expired)).status, 401);
  const { cookie } = await login();
  now += 14 * minute;
  assert.equal((await get('/api/menu', cookie)).status, 200);
  now += 14 * minute;
  assert.equal((await get('/api/menu', cookie)).status, 200);
  now += 15 * minute;
  assert.equal((await get('/api/session', cookie)).status, 401);
});

test('salary update is atomic, rejects stale pay, and computes percentage and amount in paise', async t => {
  const { get, post, login } = await fixture(t);
  const route = '/api/payroll/1/raise';
  const percent = { type: 'percent', value: 10, expected_paise: 3_000_000 };
  assert.equal((await post(route, percent)).status, 401);
  const { cookie } = await login();
  assert.equal((await post(route, { ...percent, value: 0 }, cookie)).status, 400);
  assert.equal((await post(route, { ...percent, value: 1.001 }, cookie)).status, 400);
  assert.equal((await post(route, percent, cookie)).status, 200);
  assert.equal((await post(route, percent, cookie)).status, 409);
  assert.equal((await post(route, { type: 'amount', value: 5.01, expected_paise: 3_300_000 }, cookie)).status, 200);
  assert.equal((await post(route, { type: 'percent', value: 0.1, expected_paise: 3_300_501 }, cookie)).status, 200);
  const payroll = await (await get('/api/payroll', cookie)).json();
  assert.equal(payroll.employees[0].salary_paise, 3_303_802);
  assert.deepEqual(payroll.history.map(row => [row.employee_id, row.old_paise, row.new_paise]), [
    [1, 3_300_501, 3_303_802], [1, 3_300_000, 3_300_501], [1, 3_000_000, 3_300_000],
  ]);
});

test('SQLite prevents decreases and invalid salaries and audits an approved direct update', async t => {
  const { db } = await fixture(t);
  const update = db.prepare('UPDATE employees SET salary_paise = ? WHERE id = 1');
  assert.throws(() => update.run(2_999_999), /Salary cannot be reduced/);
  assert.throws(() => update.run(1_000_000_001), /CHECK constraint failed/);
  assert.throws(() => update.run(3_000_000.5), /cannot store REAL/);
  const history = db.prepare('SELECT old_paise, new_paise FROM salary_history ORDER BY id');
  assert.deepEqual(history.all(), []);
  update.run(3_000_000);
  assert.deepEqual(history.all(), []);
  update.run(3_300_000);
  assert.deepEqual(history.all().map(row => ({ ...row })), [{ old_paise: 3_000_000, new_paise: 3_300_000 }]);
});
