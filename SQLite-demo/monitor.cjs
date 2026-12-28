'use strict';
// Standalone classroom observer. No edits to the application or its database.
const { DatabaseSync, constants } = require('node:sqlite');
const { AsyncLocalStorage } = require('node:async_hooks');
const { createServer } = require('node:http');
const { createInterface } = require('node:readline');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { stripVTControlCharacters } = require('node:util');

const root = resolve(__dirname, '..', 'Ember');
const watch = process.argv.includes('--watch');
const file = resolve(process.env.EMBER_DB || join(root, 'data', 'ember.db'));
const port = Number(process.env.EMBER_DEMO_PORT || 3081);
const context = new AsyncLocalStorage();
const format = new Intl.NumberFormat('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
const money = amount => 'INR ' + format.format(amount / 100);
const stamp = () => new Date().toLocaleTimeString('en-GB',{hour12:false});
const label = text => stripVTControlCharacters(String(text)).replace(/[\u0000-\u001f\u007f-\u009f]/g,' ');
const columns = {
  employees: '*',
  salary_history: '*',
  customers: 'id, name', // Never print contact numbers or session data.
  products: '*',
  categories: '*',
  orders: '*',
  order_items: '*',
  payments: '*'
};
let db, server, timer, input, previous, version, closing = false;

function headline(title) {
  console.log('\n' + '='.repeat(68) + '\n' + title + '\n' + '='.repeat(68));
}
function key(table, row) {
  if (table === 'order_items') return row.order_id + '/' + row.product_id;
  return String(row.id ?? row.order_id);
}
function snapshot() {
  if (watch) db.exec('BEGIN');
  try {
    const data = {};
    for (const [table, fields] of Object.entries(columns)) {
      const rows = db.prepare('SELECT ' + fields + ' FROM ' + table).all();
      data[table] = new Map(rows.map(row => [key(table,row),row]));
    }
    return data;
  } finally {
    if (watch) db.exec('ROLLBACK'); // Close the read transaction.
  }
}
function roster(data) {
  const active = [...data.employees.values()].filter(row => !row.archived_at);
  const total = active.reduce((sum,row) => sum + row.salary_paise, 0);
  console.log('Active employees  ' + active.length + '    |    Monthly payroll  ' + money(total));
}
function display(field, value) {
  if (value == null) return 'NULL';
  return field.endsWith('_paise') ? value + ' (' + money(value) + ')' : label(JSON.stringify(value));
}
function report(data, source, plans = []) {
  const events = [];
  let payroll = false;
  for (const table of Object.keys(columns)) {
    const old = previous[table];
    const next = data[table];
    for (const [id,row] of next) {
      const before = old.get(id);
      const changed = Object.keys(row).filter(k => !before || row[k] !== before[k]);
      if (!changed.length) continue;
      if (table === 'employees') payroll = true;
      let title = (before ? 'UPDATE ' : 'INSERT ') + table + '  #' + id;
      if (before && table === 'employees' && changed.includes('archived_at')) {
        title += row.archived_at ? '  [removed from active roster]' : '  [restored]';
      }
      if (before && row.name) title += '  ' + label(row.name);
      if (!before && table === 'salary_history') title += '  [salary audit row]';
      events.push(title);
      for (const field of changed) {
        const oldValue = before ? display(field,before[field]) + '  ->  ' : '';
        events.push('    ' + field.padEnd(14) + '  ' + oldValue + display(field,row[field]));
      }
    }
    for (const [id,row] of old) {
      if (!next.has(id)) {
        events.push('DELETE ' + table + '  #' + id + (row.name ? '  ' + label(row.name) : ''));
        if (table === 'employees') payroll = true;
      }
    }
  }
  previous = data;
  if (!events.length) return;
  headline(stamp() + '  |  ' + source);
  if (plans.length) {
    console.log('SQLITE PREPARE  |  compiled operations, including conditional triggers');
    for (const operation of new Set(plans)) console.log('  ' + operation);
  }
  console.log('COMMITTED ROW CHANGES  |  grouped by table');
  console.log(events.join('\n'));
  if (payroll) roster(data);
}
function showTriggers() {
  headline('Stored trigger definitions from sqlite_schema');
  const sql = "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name IN ('guard_salary_decrease','audit_salary_raise') ORDER BY name DESC";
  console.log(sql + ';\n');
  for (const row of db.prepare(sql).all()) console.log(row.sql + ';\n');
}
function history() {
  headline('Most recent salary changes  |  values in paise');
  const sql = 'SELECT h.id, e.name, h.old_paise, h.new_paise, h.changed_at\n' +
    'FROM salary_history AS h JOIN employees AS e ON e.id = h.employee_id\n' +
    'ORDER BY h.id DESC LIMIT 8';
  console.log(sql + ';');
  console.table(db.prepare(sql).all().map(row => ({...row, name:label(row.name)})));
}
function explain() {
  headline('SQLite VM  |  selected EXPLAIN instructions, no update executed');
  const sql = 'EXPLAIN UPDATE employees SET salary_paise = ? WHERE id = ? AND salary_paise = ?';
  console.log(sql + ';');
  const program = db.prepare(sql).all(3300000,1,3000000);
  let section = 'main';
  for (const op of program) {
    if (op.opcode === 'Init' && op.p4) section = op.p4.replace(/^-- TRIGGER /,'');
    if (section !== 'main' && !['guard_salary_decrease','audit_salary_raise'].includes(section)) continue;
    if (!['Init','Program','Param','Le','Ge','Trace','Insert','Halt'].includes(op.opcode)) continue;
    console.log(section.padEnd(23),String(op.addr).padStart(3),op.opcode.padEnd(9),op.p4 || '');
  }
  console.log('Program calls a trigger subprogram. Param reads row values. Trace shows SQL text.');
  console.log('EXPLAIN shows possible paths. H shows the recorded results of actual raises.');
}
function proveTrigger() {
  // Separate disposable copy of the two real table and trigger definitions.
  const lab = new DatabaseSync(':memory:');
  try {
    for (const name of ['employees','salary_history','guard_salary_decrease','audit_salary_raise']) {
      lab.exec(db.prepare('SELECT sql FROM sqlite_schema WHERE name=?').get(name).sql);
    }
    headline('Isolated SQL proof  |  private scratch database only');
    const run = sql => { console.log('\n' + sql + ';'); lab.exec(sql); };
    const query = sql => { console.log(sql + ';'); console.table(lab.prepare(sql).all()); };
    run("INSERT INTO employees (id,name,role,joined_on,salary_paise) VALUES (1,'Demo','Barista','2025-01-01',3000000)");
    const employee = 'SELECT id, name, salary_paise FROM employees';
    const audit = 'SELECT employee_id, old_paise, new_paise FROM salary_history';
    query(employee);
    query('SELECT COUNT(*) AS history_before FROM salary_history');
    run('BEGIN');
    run('UPDATE employees SET salary_paise = salary_paise + salary_paise / 10 WHERE id = 1');
    query(employee);
    console.log('No manual INSERT into salary_history. The AFTER trigger produced this row.');
    query(audit);
    try {
      run('UPDATE employees SET salary_paise = 2900000 WHERE id = 1');
    } catch (error) {
      if (!error.message.includes('Salary cannot be reduced')) throw error;
      console.log('BEFORE trigger blocked the decrease  |  ' + error.message);
    }
    query(employee);
    run('ROLLBACK');
    query(employee);
    query('SELECT COUNT(*) AS history_after_rollback FROM salary_history');
    console.log('Rollback undid both the raise and the audit row. The shop was untouched.');
  } finally { lab.close(); }
}
function help() {
  console.log('\nType a letter and press Enter');
  console.log('  T   Stored triggers       H   Salary history       R   Active roster');
  console.log('  E   SQLite bytecode       D   Isolated SQL proof   Q   Quit');
}
function startConsole() {
  previous = snapshot();
  roster(previous);
  help();
  input = createInterface({input:process.stdin,output:process.stdout});
  input.on('line',line=>{
    try {
      switch(line.trim().toUpperCase()) {
        case 'T': showTriggers(); break;
        case 'H': history(); break;
        case 'E': explain(); break;
        case 'D': proveTrigger(); break;
        case 'R': {
          const data = snapshot();
          console.table([...data.employees.values()].filter(p=>!p.archived_at).map(p=>({
            id:p.id, name:label(p.name), role:label(p.role), monthly:money(p.salary_paise)
          })));
          roster(data);
          break;
        }
        case 'Q': stop(); break;
        default: help();
      }
    } catch (err) {console.error(label(err.message));}
  });
  input.on('SIGINT',stop);
  process.on('SIGINT',stop);
}
function stop() {
  if (closing) return;
  closing = true;
  clearInterval(timer);
  input?.close();
  if (server?.listening) server.close(()=>db.close());
  else db?.close();
}
function runWatcher() {
  if (!existsSync(file)) throw Error('Start the normal Ember server first. Missing database at ' + file);
  db = new DatabaseSync(file,{readOnly:true});
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');
  headline('EMBER  /  READ-ONLY LOCAL SQLITE WATCHER');
  console.log('File  ' + file);
  console.log('Watching committed differences every 0.5 seconds. Rapid edits can merge.');
  console.log('Use the local shop connected to this file. Vercel has separate data.');
  const readVersion = () => db.prepare('PRAGMA data_version').get().data_version;
  version = readVersion();
  startConsole();
  timer = setInterval(()=>{
    try {
      const next = readVersion();
      if (next !== version) {
        report(snapshot(),'LOCAL DATABASE  /  observed changes');
        version = next;
      }
    } catch (err) {console.error('Read failed, retrying. ' + label(err.message));}
  },500);
}
function runDemo() {
  if (!existsSync(join(root,'node_modules','express','package.json'))) {
    throw Error('Keep SQLite-demo beside Ember. Install the project dependencies in Ember first.');
  }
  const app = require(join(root,'server.js')).createApp(':memory:');
  db = app.locals.db;
  const writes = new Map([[constants.SQLITE_INSERT,'INSERT'],[constants.SQLITE_UPDATE,'UPDATE'],[constants.SQLITE_DELETE,'DELETE']]);
  if (typeof db.setAuthorizer === 'function') {
    db.setAuthorizer((action,table,column,database,trigger)=>{
      const plans = context.getStore();
      if (plans && writes.has(action) && Object.hasOwn(columns,table)) {
        plans.push((trigger ? 'trigger ' + label(trigger) : 'application') + '  ->  ' +
          writes.get(action) + ' ' + table + (column ? '.' + column : ''));
      }
      return constants.SQLITE_OK;
    });
  }
  server = createServer((req,res)=>{
    const route = req.url.split('?')[0];
    if (req.method === 'GET' || req.method === 'HEAD' || !route.startsWith('/api/')) return app(req,res);
    const plans = [];
    res.once('finish',()=>{
      try {
        if (res.statusCode >= 400) {
          console.log(stamp(),req.method,label(route),'HTTP',res.statusCode,'| Request rejected');
        } else if (!db.isTransaction && !closing) {
          report(snapshot(),req.method + ' ' + label(route) + '  /  HTTP ' + res.statusCode,plans);
        }
      } catch (error) { console.error('Observer error',label(error.message)); }
    });
    context.run(plans,()=>app(req,res));
  });
  server.on('error',err=>{
    console.error(err.code === 'EADDRINUSE' ? 'Port already in use. Close the previous demo or set EMBER_DEMO_PORT.' : err.message);
    process.exitCode=1;
    stop();
  });
  server.listen(port,'127.0.0.1',()=>{
    headline('EMBER  /  LIVE SQLITE DEMO  /  TEMPORARY DATABASE');
    console.log('Open   http://127.0.0.1:' + server.address().port + '/admin.html#employees');
    console.log('Use a private browser window. Click Log in. Keep this terminal visible.');
    console.log('Only actions on this demo server appear here. Q discards the demo data.');
    startConsole();
  });
}
try {
  if (watch) runWatcher();
  else runDemo();
} catch (error) {
  console.error(label(error.message));
  process.exitCode=1;
  stop();
}
