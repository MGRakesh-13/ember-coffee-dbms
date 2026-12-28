const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { seed, imageKeys, starterMenuSize } = require('./seed');
const { registerPayroll, seedPayroll } = require('./payroll');
const { registerSessions } = require('./sessions');
const { createDatabase } = require('./database');

const paymentMethods = new Set(['Cash', 'Card', 'UPI']);
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const defaultDatabase = path.join(__dirname, 'data', 'ember.db');
class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function integer(value, min, max, field) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RequestError(400, `${field} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function text(value, max, field, optional = false) {
  if (optional && (value == null || value === '')) return '';
  if (typeof value !== 'string' || value.trim().length > max || (!optional && !value.trim())) {
    throw new RequestError(400, `${field} must be within ${max} characters.`);
  }
  return value.trim();
}

function body(req) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw new RequestError(400, 'Send a JSON object.');
  }
  return req.body;
}

function createApp(dbPath = defaultDatabase, hosting = null) {
  let local;
  if (!hosting?.client) {
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    local = new DatabaseSync(dbPath);
    local.exec('PRAGMA busy_timeout = 5000');
    local.exec('PRAGMA foreign_keys = ON');
    local.exec('BEGIN IMMEDIATE');
    try {
      local.exec(schema);
      if (!local.prepare('SELECT 1 FROM categories LIMIT 1').get()) seed(local);
      seedPayroll(local);
      local.exec('COMMIT');
    } catch (error) {
      local.close();
      throw error;
    }
  }

  const db = createDatabase(local, hosting?.client);
  const timezone = hosting?.client ? "'+330 minutes'" : "'localtime'";
  const now = `strftime('%Y-%m-%dT%H:%M:%S', 'now', ${timezone})`;
  const rangeStart = `date('now', ${timezone}, '-6 days')`;
  const rangeEnd = `date('now', ${timezone}, '+1 day')`;
  const paymentWindow = `p.paid_at >= ${rangeStart} AND p.paid_at < ${rangeEnd}`;

  const app = express();
  app.locals.db = local;
  if (hosting?.client) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '24kb' }));
  app.use('/assets', express.static(path.join(__dirname, 'public', 'assets'), { index: false }));
  app.use(registerSessions(app, hosting));
  registerPayroll(app, db);
  app.get('/api/session', (_req, res) => res.json({ signedIn: true }));

  const productSelect = `
    SELECT p.id, p.name, p.description, p.category_id, c.name AS category,
           p.price, p.stock, p.image
    FROM products AS p
    INNER JOIN categories AS c ON c.id = p.category_id
  `;
  const orderSelect = `
    SELECT o.*, (
      SELECT json_group_array(json_object(
        'product_id', i.product_id, 'name', p.name, 'quantity', i.quantity, 'price', i.unit_price
      ) ORDER BY i.product_id)
      FROM order_items AS i JOIN products AS p ON p.id = i.product_id
      WHERE i.order_id = o.id
    ) AS items
    FROM order_summary AS o
  `;
  const parseOrder = order => ({ ...order, items: JSON.parse(order.items) });
  const getOrder = async (connection, id) => {
    const order = await connection.get(`${orderSelect} WHERE o.id = ?`, id);
    return order && parseOrder(order);
  };

  app.get('/api/menu', async (_req, res) => {
    const [categories, products] = await db.read([
      { sql: 'SELECT id, name FROM categories ORDER BY id' },
      // Starter IDs are allocated first. AUTOINCREMENT keeps later additions
      // ahead of the original menu, even after a reload on another device.
      { sql: `${productSelect} ORDER BY CASE WHEN p.id > ? THEN -p.id ELSE p.id END`, args: [starterMenuSize] },
    ]);
    res.json({ categories, products });
  });

  function productValues(input) {
    const name = text(input.name, 80, 'Product name');
    const description = text(input.description, 240, 'Description');
    const category = integer(input.category_id, 1, Number.MAX_SAFE_INTEGER, 'Category ID');
    const price = integer(input.price, 1, 10000, 'Price');
    const stock = integer(input.stock, 0, 100000, 'Stock');
    if (!imageKeys.has(input.image)) throw new RequestError(400, 'Choose an available product image.');
    return [name, description, category, price, stock, input.image];
  }

  async function verifyCategory(connection, id) {
    if (!await connection.get('SELECT 1 FROM categories WHERE id = ?', id)) {
      throw new RequestError(400, 'Choose an existing category.');
    }
  }

  function routeID(req) {
    if (!/^\d+$/.test(req.params.id)) throw new RequestError(400, 'Invalid ID.');
    return integer(Number(req.params.id), 1, Number.MAX_SAFE_INTEGER, 'ID');
  }

  app.post('/api/products', async (req, res) => {
    const values = productValues(body(req));
    const product = await db.write(async tx => {
      await verifyCategory(tx, values[2]);
      const result = await tx.run(`
        INSERT INTO products (name, description, category_id, price, stock, image)
        VALUES (?, ?, ?, ?, ?, ?)
      `, ...values);
      return tx.get(`${productSelect} WHERE p.id = ?`, result.lastInsertRowid);
    });
    res.status(201).json(product);
  });

  app.put('/api/products/:id', async (req, res) => {
    const id = routeID(req);
    const input = body(req);
    const values = productValues(input);
    const expected = input.expected_stock === undefined ? null :
      integer(input.expected_stock, 0, Number.MAX_SAFE_INTEGER, 'Previous stock');
    const product = await db.write(async tx => {
      await verifyCategory(tx, values[2]);
      const result = await tx.run(`
        UPDATE products SET name = ?, description = ?, category_id = ?, price = ?, stock = ?, image = ?
        WHERE id = ? AND (? IS NULL OR stock = ?)
      `, ...values, id, expected, expected);
      const current = await tx.get(`${productSelect} WHERE p.id = ?`, id);
      if (!current) throw new RequestError(404, 'Product not found.');
      if (!result.changes) throw new RequestError(409, 'Stock changed. Refresh inventory and review the new quantity.');
      return current;
    });
    res.json(product);
  });

  app.delete('/api/products/:id', async (req, res) => {
    const id = routeID(req);
    await db.write(async tx => {
      if (await tx.get('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1', id)) {
        throw new RequestError(409, 'This product belongs to an order and cannot be deleted.');
      }
      const result = await tx.run('DELETE FROM products WHERE id = ?', id);
      if (!result.changes) throw new RequestError(404, 'Product not found.');
    });
    res.json({ deleted: true });
  });

  app.get('/api/orders', async (_req, res) => {
    const orders = await db.all(`${orderSelect} ORDER BY o.created_at DESC, o.id DESC`);
    res.json({ orders: orders.map(parseOrder) });
  });

  async function customerId(tx, name, phone) {
    if (!name) return null;
    if (phone) {
      const current = await tx.get('SELECT id FROM customers WHERE phone = ?', phone);
      if (current) return current.id;
    }
    const result = await tx.run('INSERT INTO customers (name, phone) VALUES (?, ?)', name, phone || null);
    return result.lastInsertRowid;
  }

  function paymentStatements(id, method) {
    return [
      { sql: `INSERT INTO payments (order_id, method, paid_at) VALUES (?, ?, ${now})`, args: [id, method] },
      { sql: "UPDATE orders SET status = 'Completed' WHERE id = ?", args: [id] },
    ];
  }

  app.post('/api/orders', (req, res) => submitOrder(req, res, false));
  app.post('/api/pickup', (req, res) => submitOrder(req, res, true));

  async function submitOrder(req, res, guest) {
    const input = body(req);
    const name = text(input.customer, 80, 'Customer name', !guest);
    if (guest && (input.method !== 'Pickup' || input.table_no != null)) {
      throw new RequestError(400, 'Public orders must be unpaid pickups.');
    }
    const phone = text(input.phone, 10, 'Phone number', true);
    if (phone && (!/^\d{10}$/.test(phone) || !name)) {
      throw new RequestError(400, 'Provide a customer name and a 10-digit phone number.');
    }
    const table = input.table_no == null ? null : integer(input.table_no, 1, 20, 'Table number');
    const method = input.method;
    if (method !== 'Pickup' && !paymentMethods.has(method)) {
      throw new RequestError(400, 'Choose Pickup, Cash, Card or UPI.');
    }
    if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 50) {
      throw new RequestError(400, 'An order must contain 1 to 50 different products.');
    }

    const seen = new Set();
    const items = input.items.map(item => {
      if (!item || typeof item !== 'object') throw new RequestError(400, 'Invalid order item.');
      const id = integer(item.product_id, 1, Number.MAX_SAFE_INTEGER, 'Product ID');
      if (seen.has(id)) throw new RequestError(400, 'Combine quantities for repeated products.');
      seen.add(id);
      return {
        id,
        quantity: integer(item.quantity, 1, 99, 'Quantity'),
        price: item.price === undefined ? undefined : integer(item.price, 1, 10000, 'Unit price'),
      };
    });

    const order = await db.write(async tx => {
      const rows = await tx.all(
        `SELECT id, name, price, stock FROM products WHERE id IN (${items.map(() => '?').join(', ')})`,
        ...items.map(item => item.id),
      );
      const products = new Map(rows.map(product => [product.id, product]));
      for (const item of items) {
        const product = products.get(item.id);
        if (!product) throw new RequestError(404, 'A product in this order no longer exists.');
        if (item.price !== undefined && item.price !== product.price) {
          throw new RequestError(409, `${product.name} has a new price. Refresh the menu and try again.`);
        }
        if (product.stock < item.quantity) {
          throw new RequestError(409, `${product.name} has only ${product.stock} in stock.`);
        }
      }
      const customer = await customerId(tx, name, phone);
      const result = await tx.run(
        `INSERT INTO orders (customer_id, table_no, created_at) VALUES (?, ?, ${now})`, customer, table,
      );
      const id = result.lastInsertRowid;
      const statements = items.flatMap(item => [
        { sql: 'UPDATE products SET stock = stock - ? WHERE id = ?', args: [item.quantity, item.id] },
        { sql: 'INSERT INTO order_items VALUES (?, ?, ?, ?)', args: [id, item.id, item.quantity, products.get(item.id).price] },
      ]);
      if (method !== 'Pickup') statements.push(...paymentStatements(id, method));
      await tx.batch(statements);
      return getOrder(tx, id);
    });
    if (guest) {
      // Public receipts never reveal previously stored customer details.
      const { id, status, items, total } = order;
      return res.status(201).json({ id, status, items, total });
    }
    res.status(201).json(order);
  }

  app.patch('/api/orders/:id', async (req, res) => {
    const id = routeID(req);
    const { method, status } = body(req);
    const cancel = status === 'Cancelled' && method === undefined;
    if (!cancel && (status !== undefined || !paymentMethods.has(method))) {
      throw new RequestError(400, 'Choose a payment method or cancel the pending order.');
    }
    const order = await db.write(async tx => {
      const current = await tx.get("SELECT status FROM orders WHERE id = ?", id);
      if (!current) throw new RequestError(404, 'Order not found.');
      if (current.status !== 'Pending') throw new RequestError(409, 'Only pending orders can be changed.');
      if (cancel) {
        await tx.batch([
          { sql: `
            UPDATE products
            SET stock = stock + (SELECT quantity FROM order_items WHERE order_id = ? AND product_id = products.id)
            WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ?)
          `, args: [id, id] },
          { sql: "UPDATE orders SET status = 'Cancelled' WHERE id = ?", args: [id] },
        ]);
      } else {
        await tx.batch(paymentStatements(id, method));
      }
      return getOrder(tx, id);
    });
    res.json(order);
  });

  app.get('/api/dashboard', async (_req, res) => {
    const [[metrics], days, top, low] = await db.read([
      { sql: `
      SELECT COALESCE(SUM(t.total), 0) AS sales,
             COUNT(*) AS orders, COUNT(DISTINCT o.customer_id) AS customers
      FROM payments AS p
      JOIN orders AS o ON o.id = p.order_id
      JOIN order_totals AS t ON t.order_id = o.id
      WHERE ${paymentWindow}
      ` },
      { sql: `
      WITH RECURSIVE dates(date) AS (
        SELECT ${rangeStart}
        UNION ALL
        SELECT date(date, '+1 day') FROM dates WHERE date < date('now', ${timezone})
      ), daily_sales AS (
        SELECT substr(p.paid_at, 1, 10) AS day, SUM(t.total) AS sales
        FROM payments AS p
        JOIN order_totals AS t ON t.order_id = p.order_id
        WHERE ${paymentWindow}
        GROUP BY substr(p.paid_at, 1, 10)
      )
      SELECT dates.date, COALESCE(daily_sales.sales, 0) AS sales
      FROM dates LEFT JOIN daily_sales ON dates.date = daily_sales.day
      ORDER BY dates.date
      ` },
      { sql: `
      SELECT pr.name, pr.image, SUM(i.quantity) AS quantity
      FROM order_items AS i
      JOIN products AS pr ON pr.id = i.product_id
      WHERE i.order_id IN (
        SELECT p.order_id FROM payments AS p WHERE ${paymentWindow}
      )
      GROUP BY pr.id, pr.name, pr.image
      ORDER BY quantity DESC, pr.name
      LIMIT 5
      ` },
      { sql: 'SELECT name, stock FROM products WHERE stock <= 5 ORDER BY stock, name' },
    ]);
    res.json({ ...metrics, days, top, low });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const code = error.extendedCode || error.code || '';
    const errno = error.errcode ?? error.rawCode;
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (errno === 2067 || code === 'SQLITE_CONSTRAINT_UNIQUE' ||
        (code === 'SQLITE_CONSTRAINT' && error.message.includes('UNIQUE constraint failed: products.name'))) {
      return res.status(409).json({ error: 'That product name already exists.' });
    }
    if ([787, 1811].includes(errno) && error.message.includes('FOREIGN KEY')) {
      return res.status(409).json({ error: 'This product belongs to an order and cannot be deleted.' });
    }
    if ([5, 261, 517].includes(errno) || /SQLITE_(BUSY|LOCKED)/.test(code)) {
      return res.status(503).json({ error: 'Database busy. Try again in a moment.' });
    }
    console.error(error);
    res.status(500).json({ error: 'Could not finish the request.' });
  });
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3080);
  createApp(process.env.EMBER_DB || defaultDatabase).listen(port, '127.0.0.1', () => {
    console.log(`Ember Coffee ready at http://localhost:${port}`);
  });
}

module.exports = { createApp };
