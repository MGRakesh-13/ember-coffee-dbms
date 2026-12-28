const { DatabaseSync } = require('node:sqlite');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { seed } = require('./seed');
const { seedPayroll, upgradePayroll } = require('./payroll');

const tables = ['categories','products','customers','orders','order_items','payments','employees','salary_history'];
// Increments participate in the transaction that makes the change. A rollback
// leaves the old revision intact, even if several order lines were written.
const changes = [
  'CREATE TABLE IF NOT EXISTS shop_revision (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL) STRICT;',
  'INSERT OR IGNORE INTO shop_revision VALUES (1,0);',
  "CREATE INDEX IF NOT EXISTS idx_pending ON orders(status) WHERE status='Pending';",
  ...tables.flatMap(table => ['INSERT','UPDATE','DELETE'].map(action =>
    `CREATE TRIGGER IF NOT EXISTS sync_${table}_${action} AFTER ${action} ON ${table}
     BEGIN UPDATE shop_revision SET revision=revision+1 WHERE id=1; END;`))
].join('\n');

function initialRows(schema) {
  // Generate the same fictional dataset as the desktop demo. Send one
  // parameterised INSERT per table, preserving primary and foreign keys.
  const scratch = new DatabaseSync(':memory:');
  try {
    scratch.exec(schema);
    seed(scratch);
    seedPayroll(scratch);
    return tables.flatMap(table => {
      const rows = scratch.prepare('SELECT * FROM ' + table).all();
      if (!rows.length) return [];
      const columns = Object.keys(rows[0]);
      const group = '(' + columns.map(() => '?').join(',') + ')';
      return [{
        sql: `INSERT INTO ${table} (${columns.join(',')}) VALUES ${rows.map(() => group).join(',')}`,
        args: rows.flatMap(row => Object.values(row))
      }];
    });
  } finally {
    scratch.close();
  }
}

async function initializeCloud(client) {
  const ready = async () => (await client.execute(
    "SELECT 1 FROM ember_install WHERE version=1"
  )).rows.length > 0;
  const exists = await client.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ember_install'");
  if (exists.rows.length && await ready()) return upgradePayroll(client);
  const schema = readFileSync(join(__dirname, 'schema.sql'),'utf8').replaceAll("'localtime'", "'+330 minutes'");
  await client.executeMultiple(schema + '\n' + changes + `
    CREATE TABLE IF NOT EXISTS staff_sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS ember_install (version INTEGER PRIMARY KEY) STRICT;
  `);
  // Competing cold starts race on a unique marker in the same transaction as
  // the seed. Never overwrite a populated shop or re-create deleted products.
  try {
    await client.batch(['INSERT INTO ember_install VALUES(1)', ...initialRows(schema)], 'write');
  } catch (error) {
    if (!await ready()) throw error;
  }
}

module.exports = { changes, initializeCloud };
