-- 1. Menu and category | INNER JOIN
SELECT p.name, c.name AS category, p.price, p.stock
FROM products AS p
JOIN categories AS c ON c.id = p.category_id
ORDER BY p.id;

-- 2. Recent tickets including walk-ins and unpaid orders | LEFT JOIN
SELECT o.id, COALESCE(c.name, 'Walk-in') AS guest,
       o.status, p.method, t.total
FROM orders AS o
LEFT JOIN customers AS c ON c.id = o.customer_id
LEFT JOIN payments AS p ON p.order_id = o.id
LEFT JOIN order_totals AS t ON t.order_id = o.id
ORDER BY o.id DESC LIMIT 8;

-- 3. Latest order | composite key and stored price
SELECT i.order_id, p.name, i.quantity, i.unit_price,
       i.quantity * i.unit_price AS line_total
FROM order_items AS i JOIN products AS p ON p.id = i.product_id
WHERE i.order_id = (SELECT MAX(id) FROM orders);

-- 4. Bestsellers | paid orders only, seven calendar days
SELECT pr.name, SUM(i.quantity) AS units
FROM order_items AS i JOIN products AS pr ON pr.id = i.product_id
WHERE i.order_id IN (
  SELECT order_id FROM payments
  WHERE paid_at >= date('now','localtime','-6 days')
    AND paid_at < date('now','localtime','+1 day')
)
GROUP BY pr.id, pr.name
ORDER BY units DESC, pr.name LIMIT 5;

-- 5. Seven-day dashboard | each payment appears once
SELECT COALESCE(SUM(t.total),0) AS sales, COUNT(*) AS orders,
       COUNT(DISTINCT o.customer_id) AS customers
FROM payments AS p JOIN orders AS o ON o.id = p.order_id
JOIN order_totals AS t ON t.order_id = o.id
WHERE p.paid_at >= date('now','localtime','-6 days')
  AND p.paid_at < date('now','localtime','+1 day');

-- 6. Low stock | including zero
SELECT name, stock FROM products WHERE stock <= 5 ORDER BY stock, name;

-- 7. Extra exercise | filter groups after aggregation
SELECT order_id, SUM(quantity * unit_price) AS total
FROM order_items GROUP BY order_id
HAVING SUM(quantity * unit_price) >= 500
ORDER BY order_id DESC LIMIT 8;

-- 8. Check for an indexed lookup
EXPLAIN QUERY PLAN
SELECT order_id FROM payments
WHERE paid_at >= date('now','localtime','-6 days');

-- 9. Integrity audit | expect zero rows
PRAGMA foreign_key_check;

-- 10. All employees, including former staff, and their logged pay changes
SELECT e.name, e.role, e.salary_paise / 100.0 AS current_rupees,
       h.old_paise / 100.0 AS previous_rupees,
       h.new_paise / 100.0 AS revised_rupees, h.changed_at
FROM employees AS e LEFT JOIN salary_history AS h ON h.employee_id=e.id
ORDER BY e.id, h.id DESC;

-- 11. Assertion check | no invalid history rows should exist
SELECT * FROM salary_history WHERE new_paise <= old_paise;

-- 12. Employees dashboard | each active employee contributes one salary
SELECT COUNT(*) AS active_count,
       COALESCE(SUM(salary_paise), 0) / 100.0 AS monthly_rupees
FROM employees
WHERE archived_at IS NULL;
