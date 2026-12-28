const assert = require('node:assert/strict');
const { randomBytes, scryptSync } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { tmpdir } = require('node:os');
const { createClient } = require('@libsql/client');
const test = require('node:test');
const { initializeCloud } = require('../cloud');
const { createApp } = require('../server');

async function verifyShared(root) {
  const url = pathToFileURL(join(root, 'shop.db')).href;
  const clients = [createClient({ url }), createClient({ url })];
  const servers = [];
  try {
    await initializeCloud(clients[0]);
    // Reproduce the prior schema on the disposable database before either
    // server runs its startup migration.
    await clients[0].execute('UPDATE employees SET salary_paise = salary_paise + 100 WHERE id = 2');
    await clients[0].execute('ALTER TABLE employees DROP COLUMN archived_at');
    await initializeCloud(clients[1]);
    const password = randomBytes(20).toString('hex');
    const salt = randomBytes(16).toString('hex');
    const staffHash = salt + '.' + scryptSync(password, salt, 32).toString('hex');
    const [staff, customer] = await Promise.all(clients.map(async client => {
      const server = createApp(null, { client, staffHash }).listen(0, '127.0.0.1');
      servers.push(server);
      await once(server, 'listening');
      const base = 'http://127.0.0.1:' + server.address().port + '/api';
      return async (path, method = 'GET', data, cookie) => {
        const response = await fetch(base + path, {
          method,
          headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
          body: data === undefined ? undefined : JSON.stringify(data),
        });
        return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
      };
    }));

    assert.equal((await customer('/orders')).status, 401);
    assert.equal((await customer('/payroll')).status, 401);
    assert.equal((await customer('/demo-login')).body.password, undefined);
    const logged = await staff('/payroll/unlock', 'POST', { username: 'owner', password });
    assert.equal(logged.status, 200);
    const cookie = logged.cookie;
    assert.equal((await customer('/session', 'GET', undefined, cookie)).status, 200);
    const migrated = (await customer('/payroll', 'GET', undefined, cookie)).body;
    assert.equal(migrated.employees.find(e => e.id === 2).salary_paise, 2800100);
    assert.deepEqual(migrated.former, []);
    assert.equal(migrated.history.find(entry => entry.employee_id === 2).new_paise, 2800100);

    const menu = () => customer('/menu').then(result => result.body.products);
    const original = (await menu()).find(product => product.id === 3);
    const duplicate = await staff('/products', 'POST', original, cookie);
    assert.equal(duplicate.status, 409, JSON.stringify(duplicate.body));
    const before = (await customer('/changes')).body;
    const sold = { customer: 'Shared test order', method: 'Pickup', items: [{ product_id: original.id, quantity: original.stock, price: original.price }] };
    const outcomes = await Promise.all([customer('/pickup', 'POST', sold), staff('/pickup', 'POST', sold)]);
    assert.equal(outcomes.filter(result => result.status === 201).length, 1, JSON.stringify(outcomes));
    assert.ok(outcomes.some(result => [409, 503].includes(result.status)), JSON.stringify(outcomes));
    const received = outcomes.find(result => result.status === 201).body;
    const after = (await customer('/changes')).body;
    assert.notEqual(after.revision, before.revision);
    assert.equal(after.pending, null);
    assert.equal((await menu()).find(product => product.id === original.id).stock, 0);
    const staffOrders = (await staff('/orders', 'GET', undefined, cookie)).body.orders;
    assert.equal(staffOrders.filter(order => order.id === received.id).length, 1);
    assert.equal(staffOrders.find(order => order.id === received.id).total, received.total);
    assert.equal((await staff('/products/' + original.id, 'PUT', { ...original, expected_stock: original.stock }, cookie)).status, 409);

    const dashboard = () => staff('/dashboard', 'GET', undefined, cookie).then(result => result.body);
    const startingSales = (await dashboard()).sales;
    const settled = await staff('/orders/' + received.id, 'PATCH', { method: 'UPI' }, cookie);
    assert.equal(settled.status, 200, JSON.stringify(settled.body));
    assert.equal((await dashboard()).sales, startingSales + received.total);
    const raise = await staff('/payroll/1/raise', 'POST', { type: 'amount', value: 1, expected_paise: 3000000 }, cookie);
    assert.equal(raise.status, 200, JSON.stringify(raise.body));
    const payroll = (await customer('/payroll', 'GET', undefined, cookie)).body;
    assert.equal(payroll.history[0].new_paise, 3000100);
    assert.equal(payroll.history[0].old_paise, 3000000);
    const hire = { name:'Meera Roy', role:'Barista', joined_on:'2025-01-07', salary_paise:2015025 };
    const created = await staff('/payroll', 'POST', hire, cookie);
    assert.equal(created.status, 201);
    const roster = (await customer('/payroll', 'GET', undefined, cookie)).body;
    assert.deepEqual(roster.employees.find(e => e.id === created.body.id), { ...hire, id:created.body.id });
    assert.equal(roster.history.length, payroll.history.length);
    const employee = roster.employees.find(e => e.id === 1);
    const nextRole = { name:employee.name, role:'Shop Manager', joined_on:employee.joined_on };
    const edited = await staff('/payroll/1', 'PUT', { ...nextRole, expected:employee }, cookie);
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const otherRoster = () => customer('/payroll', 'GET', undefined, cookie).then(result => result.body);
    const latest = (await otherRoster()).employees.find(e => e.id === 1);
    assert.deepEqual(latest, { ...employee, ...nextRole });
    const beforeRemoval = (await customer('/changes')).body.revision;
    const removed = await staff('/payroll/1', 'DELETE', { expected:latest }, cookie);
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.notEqual((await customer('/changes')).body.revision, beforeRemoval);
    const archived = await otherRoster();
    assert.equal(archived.employees.some(e => e.id === 1), false);
    assert.deepEqual(archived.history, payroll.history);
    const former = archived.former.find(e => e.id === 1);
    assert.ok(former.archived_at);
    assert.equal((await customer('/payroll/1/restore', 'POST', { expected:former }, cookie)).status, 200);
    const restored = (await staff('/payroll', 'GET', undefined, cookie)).body;
    assert.equal(restored.summary.active_count, archived.summary.active_count + 1);
    assert.equal(restored.summary.monthly_paise, archived.summary.monthly_paise + latest.salary_paise);
    assert.deepEqual(restored.employees.find(e => e.id === 1), latest);
    assert.equal(restored.former.some(e => e.id === 1), false);
  } finally {
    for (const server of servers) await new Promise(resolve => server.close(resolve));
    for (const client of clients) client.close();
  }
}

if (process.argv[2] === '--verify-shared') {
  verifyShared(process.argv[3]).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  test('two server instances see shared orders, stock and salary history', async t => {
    const root = mkdtempSync(join(tmpdir(), 'ember-shared-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    // Exiting the child releases native file handles before Windows cleanup.
    await promisify(execFile)(process.execPath, [__filename, '--verify-shared', root], { timeout: 15000 });
  });
}
