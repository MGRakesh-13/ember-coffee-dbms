const { jsonOnly } = require('./sessions');
const salaryLimit = 1_000_000_000;
const archiveColumn = 'ALTER TABLE employees ADD COLUMN archived_at TEXT';
const hasArchive = columns => columns.some(column => column.name === 'archived_at');

// Older databases already contain employees and audit rows. A nullable
// column keeps every existing employee active without rebuilding either table.
async function upgradePayroll(client) {
  const columns = async () => (await client.execute('PRAGMA table_info(employees)')).rows;
  if (hasArchive(await columns())) return;
  try {
    await client.execute(archiveColumn);
  } catch (error) {
    // Another cold start may have completed the same migration.
    if (!hasArchive(await columns())) throw error;
  }
}

function seedPayroll(db) {
  if (!hasArchive(db.prepare('PRAGMA table_info(employees)').all())) db.exec(archiveColumn);
  if (db.prepare('SELECT 1 FROM employees LIMIT 1').get()) return;
  const add = db.prepare('INSERT INTO employees (name, role, joined_on, salary_paise) VALUES (?, ?, ?, ?)');
  add.run('Sana Kapoor', 'Shift Supervisor', '2024-03-12', 3_000_000);
  add.run('Aarav Mehta', 'Lead Barista', '2024-07-08', 2_800_000);
  add.run('Ishani Rao', 'Barista', '2025-02-17', 2_350_000);
  add.run('Dev Iyer', 'Cashier', '2025-06-09', 2_200_000);
  add.run('Nila Shah', 'Bakery Assistant', '2025-09-22', 2_100_000);
}

function roundedRaise(salary, type, value) {
  // Parse up to two decimal places into exact hundredths before arithmetic.
  const [whole, fraction = ''] = String(value).split('.');
  const hundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (type === 'amount') return hundredths;
  return (BigInt(salary) * hundredths + 5000n) / 10000n;
}

function registerPayroll(app, db) {
  const root = '/api/payroll';
  app.get(root, async (_req, res) => {
    const [employees, former, history, [summary]] = await db.read([
      { sql: 'SELECT id, name, role, joined_on, salary_paise FROM employees WHERE archived_at IS NULL ORDER BY id' },
      { sql: `SELECT id, name, role, joined_on, salary_paise, archived_at FROM employees
              WHERE archived_at IS NOT NULL ORDER BY archived_at DESC, id` },
      { sql: `
        SELECT h.id, h.employee_id, e.name, h.old_paise, h.new_paise, h.changed_at
        FROM salary_history AS h
        INNER JOIN employees AS e ON e.id = h.employee_id
        ORDER BY h.id DESC
      ` },
      { sql: `SELECT COUNT(*) AS active_count, COALESCE(SUM(salary_paise), 0) AS monthly_paise
              FROM employees WHERE archived_at IS NULL` },
    ]);
    res.json({ configured: true, unlocked: true, employees, former, history, summary });
  });

  function validateDetails(req, res, next) {
    const { name, role, joined_on: start } = req.body;
    for (const [label, value] of [['Name', name], ['Role', role]]) {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > 80) {
        return res.status(400).json({ error: label + ' must be between 1 and 80 characters.' });
      }
    }
    if (typeof start !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(start) ||
        !Number.isFinite(Date.parse(start)) || new Date(start).toISOString().slice(0, 10) !== start) {
      return res.status(400).json({ error: 'Enter a valid start date.' });
    }
    next();
  }

  app.post(root, jsonOnly, validateDetails, async (req, res) => {
    const { name, role, joined_on: start, salary_paise: salary } = req.body;
    if (!Number.isSafeInteger(salary) || salary < 1 || salary > salaryLimit) {
      return res.status(400).json({ error: 'Enter a monthly salary from ₹0.01 to ₹1,00,00,000.' });
    }
    const result = await db.run(
      'INSERT INTO employees (name, role, joined_on, salary_paise) VALUES (?, ?, ?, ?)',
      name.trim(), role.trim(), start, salary
    );
    res.status(201).json({ id: result.lastInsertRowid });
  });

  function validId(req, res, next) {
    const id = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Invalid employee ID.' });
    }
    next();
  }

  // Compare the row displayed when the dialog opened, so an older browser
  // cannot silently revert another manager's edit or archive a changed record.
  async function changeEmployee(req, res, set, values, restoring = false) {
    const id = Number(req.params.id);
    const { expected } = req.body;
    if (!expected || !['name', 'role', 'joined_on'].every(key => typeof expected[key] === 'string') ||
        !Number.isSafeInteger(expected.salary_paise) || (restoring && typeof expected.archived_at !== 'string')) {
      return res.status(400).json({ error: 'Refresh the roster and try again.' });
    }
    const updated = await db.run(`UPDATE employees SET ${set}
      WHERE id = ? AND name = ? AND role = ? AND joined_on = ? AND salary_paise = ? AND archived_at IS ?`,
      ...values, id, expected.name, expected.role, expected.joined_on, expected.salary_paise,
      restoring ? expected.archived_at : null);
    if (!updated.changes) return res.status(409).json({ error: 'This record changed. Reopen it to review the latest details.' });
    res.json({ id });
  }

  app.put(root + '/:id', jsonOnly, validId, validateDetails, (req, res) => {
    const { name, role, joined_on } = req.body;
    if ('salary_paise' in req.body || 'salary' in req.body) {
      return res.status(400).json({ error: 'Use Raise salary to change monthly pay.' });
    }
    return changeEmployee(req, res, 'name = ?, role = ?, joined_on = ?', [name.trim(), role.trim(), joined_on]);
  });
  app.delete(root + '/:id', jsonOnly, validId, (req, res) =>
    changeEmployee(req, res, 'archived_at = ?', [new Date().toISOString()]));
  app.post(root + '/:id/restore', jsonOnly, validId, (req, res) =>
    changeEmployee(req, res, 'archived_at = NULL', [], true));

  app.post(root + '/:id/raise', jsonOnly, validId, async (req, res) => {
    const id = Number(req.params.id);
    const { type, value, expected_paise: expected } = req.body;
    if (!['amount', 'percent'].includes(type) || typeof value !== 'number' ||
        value <= 0 || !/^\d{1,8}(?:\.\d{1,2})?$/.test(String(value))) {
      return res.status(400).json({ error: 'Enter a positive raise with up to two decimal places.' });
    }
    if (!Number.isSafeInteger(expected) || expected < 1 || expected > salaryLimit) {
      return res.status(400).json({ error: 'Refresh payroll and try again.' });
    }
    const employee = await db.get('SELECT salary_paise FROM employees WHERE id = ? AND archived_at IS NULL', id);
    if (!employee) return res.status(404).json({ error: 'Employee not found.' });
    const conflict = 'This salary changed. Refresh payroll before recording another raise.';
    if (employee.salary_paise !== expected) return res.status(409).json({ error: conflict });
    const increment = roundedRaise(expected, type, value);
    if (increment < 1n) return res.status(400).json({ error: 'The raise must add at least one paisa.' });
    const total = BigInt(expected) + increment;
    if (total > BigInt(salaryLimit)) return res.status(400).json({ error: 'The new salary exceeds the allowed limit.' });

    // The conditional update handles stale clients. SQLite commits the raise and trigger audit together.
    const updated = await db.run('UPDATE employees SET salary_paise = ? WHERE id = ? AND salary_paise = ? AND archived_at IS NULL',
      Number(total), id, expected);
    if (!updated.changes) return res.status(409).json({ error: conflict });
    res.json({ ok: true });
  });
}

module.exports = { registerPayroll, seedPayroll, upgradePayroll };
