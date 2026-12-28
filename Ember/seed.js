const menu = [
  ['Cappuccino', 'Double espresso, steamed milk and a crown of velvety microfoam.', 1, 180, 42, 'cappuccino'],
  ['Caffè Latte', 'A mellow espresso with silky steamed milk.', 1, 190, 38, 'latte'],
  ['Espresso', 'A concentrated shot with dark chocolate and toasted almond notes.', 1, 120, 5, 'espresso'],
  ['Americano', 'Our house espresso opened up with hot water.', 1, 150, 27, 'americano'],
  ['Flat White', 'Two ristretto shots folded into fine, glossy microfoam.', 1, 200, 22, 'flatwhite'],
  ['Mocha', 'Dark cacao meets espresso and steamed milk.', 1, 220, 19, 'mocha'],
  ['Iced Latte', 'Fresh espresso and cold milk poured over ice.', 2, 210, 28, 'icedlatte'],
  ['Cold Brew', 'Slow-steeped for a clean finish with caramel notes.', 2, 230, 16, 'coldbrew'],
  ['Iced Mocha', 'Espresso, chilled milk and dark chocolate over ice.', 2, 240, 0, 'icedmocha'],
  ['Butter Croissant', 'Flaky, golden layers made with cultured butter.', 3, 140, 16, 'croissant'],
  ['Chocolate Cookie', 'A soft-baked cookie with dark chocolate chunks.', 3, 100, 3, 'cookie'],
  ['Blueberry Muffin', 'A tender muffin filled with blueberries.', 3, 130, 10, 'muffin'],
];

function seed(db) {
  const insertCategory = db.prepare('INSERT INTO categories (name) VALUES (?)');
  for (const category of ['Hot coffee', 'Iced drinks', 'Bakery']) insertCategory.run(category);
  const insertProduct = db.prepare(`
    INSERT INTO products (name, description, category_id, price, stock, image)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const product of menu) insertProduct.run(...product);

  const names = ['Asha Mehta', 'Neil Rao', 'Mira Shah', 'Kabir Singh', 'Ananya Das', 'Riya Sen'];
  const insertCustomer = db.prepare('INSERT INTO customers (name) VALUES (?)');
  for (const name of names) insertCustomer.run(name);

  const insertOrder = db.prepare(`
    INSERT INTO orders (customer_id, table_no, status, created_at)
    VALUES (?, ?, ?, date('now', 'localtime', ?) || ?)
  `);
  const insertItem = db.prepare('INSERT INTO order_items VALUES (?, ?, ?, ?)');
  const insertPayment = db.prepare(`
    INSERT INTO payments (order_id, method, paid_at)
    SELECT id, ?, created_at FROM orders WHERE id = ?
  `);
  const days = [4, 6, 5, 9, 7, 11, 8];
  for (const [day, count] of days.entries()) {
    for (let n = 0; n < count; n += 1) {
      const offset = `${day - 6} days`;
      const time = `T${String(8 + n).padStart(2, '0')}:15:00`;
      const order = insertOrder.run(n % 4 === 0 ? null : (day + n) % names.length + 1,
        n % 5 === 0 ? null : n + 1, 'Completed', offset, time);
      const drink = [1, 2, 1, 3, 4, 5, 6, 7, 8][(n + day) % 9];
      insertItem.run(order.lastInsertRowid, drink, 1 + (n + day) % 3, menu[drink - 1][3]);
      if (n % 3 === 0) insertItem.run(order.lastInsertRowid, 10, 1, menu[9][3]);
      insertPayment.run(['Cash', 'UPI', 'Card'][n % 3], order.lastInsertRowid);
    }
  }
  const pending = db.prepare("INSERT INTO orders (customer_id, status) VALUES (1, 'Pending')").run();
  insertItem.run(pending.lastInsertRowid, 2, 1, menu[1][3]);
  insertItem.run(pending.lastInsertRowid, 10, 1, menu[9][3]);
  db.exec('UPDATE products SET stock = stock - 1 WHERE id IN (2, 10)');
}

module.exports = { seed, starterMenuSize: menu.length, imageKeys: new Set(menu.map(product => product[5])) };
