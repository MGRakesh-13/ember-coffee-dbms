function localConnection(db) {
  return {
    all: (sql, ...args) => db.prepare(sql).all(...args),
    get: (sql, ...args) => db.prepare(sql).get(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    batch: statements => statements.map(({ sql, args = [] }) =>
      db.prepare(sql)[/^\s*(SELECT|WITH)\b/i.test(sql) ? 'all' : 'run'](...args)),
  };
}

function remoteConnection(client) {
  const execute = (sql, args) => client.execute({ sql, args });
  return {
    all: async (sql, ...args) => (await execute(sql, args)).rows,
    get: async (sql, ...args) => (await execute(sql, args)).rows[0],
    run: async (sql, ...args) => {
      const result = await execute(sql, args);
      return { changes: result.rowsAffected, lastInsertRowid: Number(result.lastInsertRowid ?? 0) };
    },
    batch: async statements => (await client.batch(statements))
      .map(result => result.rows.length ? result.rows : []),
  };
}

function createDatabase(local, client) {
  if (client) {
    return {
      ...remoteConnection(client),
      read: async statements => {
        const results = await client.batch(statements, 'read');
        return results.map(result => result.rows);
      },
      write: async action => {
        const tx = await client.transaction('write');
        try {
          const result = await action(remoteConnection(tx));
          await tx.commit();
          return result;
        } catch (error) {
          if (!tx.closed) await tx.rollback().catch(() => {});
          throw error;
        } finally {
          tx.close();
        }
      },
    };
  }

  const connection = localConnection(local);
  // One synchronous local connection serves concurrent HTTP requests. Keep
  // unrelated operations outside a transaction even when its caller awaits.
  let pending = Promise.resolve();
  function enqueue(action) {
    const result = pending.then(action);
    pending = result.catch(() => {});
    return result;
  }
  return {
    all: (...args) => enqueue(() => connection.all(...args)),
    get: (...args) => enqueue(() => connection.get(...args)),
    run: (...args) => enqueue(() => connection.run(...args)),
    read: statements => enqueue(() => connection.batch(statements)),
    write: action => enqueue(async () => {
      local.exec('BEGIN IMMEDIATE');
      try {
        const result = await action(connection);
        local.exec('COMMIT');
        return result;
      } catch (error) {
        local.exec('ROLLBACK');
        throw error;
      }
    }),
  };
}

module.exports = { createDatabase };
