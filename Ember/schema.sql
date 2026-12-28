PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) > 0)
) STRICT;

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 80),
    description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 240),
    price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 10000),
    stock INTEGER NOT NULL CHECK (stock >= 0),
    image TEXT NOT NULL CHECK (length(image) BETWEEN 1 AND 30)
) STRICT;

CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    phone TEXT UNIQUE CHECK (phone IS NULL OR (length(phone) = 10 AND phone NOT GLOB '*[^0-9]*'))
) STRICT;

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    customer_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT,
    table_no INTEGER CHECK (table_no BETWEEN 1 AND 20),
    status TEXT NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Completed', 'Cancelled')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
) STRICT;

-- Store the unit price at checkout so menu edits never change old totals.
CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
    unit_price INTEGER NOT NULL CHECK (unit_price BETWEEN 1 AND 10000),
    PRIMARY KEY (order_id, product_id)
) STRICT;

CREATE TABLE IF NOT EXISTS payments (
    order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
    method TEXT NOT NULL CHECK (method IN ('Cash', 'Card', 'UPI')),
    paid_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_items_product ON order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);

CREATE VIEW IF NOT EXISTS order_totals AS
SELECT order_id, SUM(quantity * unit_price) AS total
FROM order_items
GROUP BY order_id;

CREATE VIEW IF NOT EXISTS order_summary AS
SELECT o.id, c.name AS customer, c.phone, o.table_no,
       COALESCE(p.method, 'Pickup') AS method, o.status, o.created_at,
       COALESCE(t.total, 0) AS total
FROM orders AS o
LEFT JOIN customers AS c ON c.id = o.customer_id
LEFT JOIN payments AS p ON p.order_id = o.id
LEFT JOIN order_totals AS t ON t.order_id = o.id;

CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
    role TEXT NOT NULL CHECK (length(trim(role)) BETWEEN 1 AND 80),
    joined_on TEXT NOT NULL CHECK (date(joined_on) IS joined_on),
    salary_paise INTEGER NOT NULL CHECK (salary_paise BETWEEN 1 AND 1000000000),
    archived_at TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS salary_history (
    id INTEGER PRIMARY KEY,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    old_paise INTEGER NOT NULL CHECK (old_paise BETWEEN 1 AND 1000000000),
    new_paise INTEGER NOT NULL CHECK (new_paise > old_paise AND new_paise <= 1000000000),
    changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_salary_history_employee ON salary_history(employee_id, id DESC);

CREATE TRIGGER IF NOT EXISTS guard_salary_decrease
BEFORE UPDATE OF salary_paise ON employees
WHEN NEW.salary_paise < OLD.salary_paise
BEGIN
    SELECT RAISE(ABORT, 'Salary cannot be reduced.');
END;

CREATE TRIGGER IF NOT EXISTS audit_salary_raise
AFTER UPDATE OF salary_paise ON employees
WHEN NEW.salary_paise > OLD.salary_paise
BEGIN
    INSERT INTO salary_history (employee_id, old_paise, new_paise)
    VALUES (NEW.id, OLD.salary_paise, NEW.salary_paise);
END;
