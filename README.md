# Ember Coffee | Coffee Shop Management System

A DBMS mini project built with Node.js 24, Express 5 and SQLite. A customer can reserve a pickup before paying. The reservation reduces stock, and the cashier's payment makes the order count towards sales. Staff can also manage inventory, employees and salary history.

[Storefront](https://ember-coffee-dbms.vercel.app/) · [SQL schema](Ember/schema.sql) · [12 SQL examples](Ember/study.sql) · [ER diagram](docs/er-diagram.png) · [Relational schema](docs/relational-schema.png)

## Where to look during the demo

| Topic | Source | What to show |
| --- | --- | --- |
| Tables and keys | [schema.sql](Ember/schema.sql#L3-L46) | The two foreign keys in `order_items` form its primary key. An order can contain many products and a product can appear in many orders. |
| Order totals | [SQL views](Ember/schema.sql#L53-L65) | `order_totals` uses the price saved on each order line. `order_summary` keeps walk-ins and unpaid orders visible with LEFT JOINs. |
| Stock and payments | [Order routes](Ember/server.js#L198-L297) and [transaction handling](Ember/database.js#L25-L75) | A failed checkout rolls back its writes. Settling an existing pickup records a payment without deducting stock again. |
| Inventory | [Product routes](Ember/server.js#L100-L175) | Create, read, update and delete menu items. Foreign keys protect products that appear on tickets. |
| Payroll | [Employee routes](Ember/payroll.js#L38) and [salary triggers](Ember/schema.sql#L86) | The server calculates raises in paise. SQLite blocks decreases and automatically records the old and new salary. |
| SQL queries | [study.sql](Ember/study.sql) | Joins, subqueries, GROUP BY, HAVING, a query plan and integrity checks. Queries 10–12 cover pay history and monthly payroll. |
| Updates between devices | [Revision triggers](Ember/cloud.js#L7-L17) and [browser polling](Ember/public/sync.js) | A committed change updates the revision. Active browsers check for changes about every 2.5 seconds. |
| Access and deployment | [Sessions](Ember/sessions.js), [Vercel entry point](Ember/api/index.js) and [embedded storage](Ember/embedded.js) | The hosted app supports managed Turso or an embedded libSQL snapshot in private Vercel Blob. Local SQLite runs separately. |

## Run the live SQLite demonstration

Install Node.js 24.x. From the repository root, run these commands once per fresh clone.

```sh
cd Ember
npm ci --ignore-scripts
cd ..
node SQLite-demo/monitor.cjs
```

Open [Employees](http://127.0.0.1:3081/admin.html#employees) in a private browser window and click **Log in** with the prefilled local demo details. Keep the terminal visible. This demo creates a temporary database with [sample orders](Ember/seed.js) and [fictional employees](Ember/payroll.js).

1. Add a fictional employee with a monthly salary of ₹20,000. Type **R** and press Enter to show the roster.
2. Type **T** and press Enter to display the SQL trigger definitions.
3. Confirm a 10% raise in the browser. The new monthly salary is ₹22,000. Type **H** to inspect the audit row.
4. Type **E** to inspect SQLite instructions or **D** for a separate rollback demonstration. Press Enter after each command.
5. Type **Q** and press Enter to close the temporary shop and discard its data.

## Run the persistent local shop

After installing dependencies, run the following from the repository root.

```sh
cd Ember
npm start
```

Visit [the storefront](http://127.0.0.1:3080/). The first launch creates `Ember/data/ember.db`. In another terminal at the repository root, run `node Ember/study.js` for the read-only queries, or `node SQLite-demo/monitor.cjs --watch` to observe changes to this file. The watcher cannot see the hosted shop or the in-memory demo.

## Test the backend

```sh
cd Ember
npm test
```

The [test suite](Ember/test) exercises checkout rollback, competing purchases, duplicate products, session checks, employee updates, salary triggers and two servers sharing a test database. It uses isolated data.

For Windows launchers, API details and deployment settings, see the [application guide](Ember/README.md). Use `Ember` as the Vercel project root if deploying a separate copy. Local setup needs no cloud credentials. Keep all deployment secrets and database files outside Git. Use fictional data only. Payments are simulated.
