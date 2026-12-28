# Ember Coffee

A local DBMS mini project using HTML, CSS, vanilla JavaScript, Express 5 and SQLite through Node.js 24. Use fictional information only. Payments are simulated.

The storefront is public. For the offline demo, Staff opens a prefilled owner login. On the shared site, the owner password is private. Save it only in your own browser. Both staff screens use this account, including salary controls.

## Shared deployment

Open https://ember-coffee-dbms.vercel.app/ on two devices. Place a pickup under a fictional name on one and open Staff → Orders on the other. New orders reserve stock. Complete one to update sales or cancel it to return the stock. Browsers poll GET /api/changes every 2.5 seconds plus network time. A transaction changes the revision via database triggers. Screens fetch fresh data after the revision changes. Hidden tabs may be throttled and check again on focus. A cart stays in its own browser. The local SQLite file remains separate.

The Vercel function supports two deployments. The embedded setup runs Turso's libSQL engine on a temporary file per request and stores a shared database in private Vercel Blob. Each update uses a conditional write with the previous ETag. A competing save can return HTTP 409. Review the latest values before retrying. This is for small demos only, with an 8 MiB database limit. The preview uses a different database. No per-browser databases are imported. Keep BLOB_READ_WRITE_TOKEN private.

To use managed Turso Cloud, configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN together in Vercel and redeploy. The server uses direct database transactions when both are set. An empty database receives fresh sample data. To retain shared data, pause writes and privately migrate the current database first. Never switch between stores during a demo. Neither mode copies records to the other. Keep all credentials out of public files.

Both hosted modes require EMBER_STAFF_HASH. This is the random salt, a dot and the hexadecimal output of Node crypto.scryptSync(password, salt, 32). The password is deliberately absent from this distribution. Hosted login creates a 15-minute session. Background checks do not extend it. Staff can sign back in or log out from either screen. Anyone with the staff password can manage salary, inventory and orders. Use fictional data only.

## Run

Open **Start Ember.cmd** on Windows and keep the terminal open. Visit http://127.0.0.1:3080/ in a browser. Press Ctrl+C in that terminal to stop. Requires Node.js 24.x. The launcher installs locked packages on first use, which requires internet.

For other systems, run `npm ci --ignore-scripts` once from this folder, then `npm start`. Use `npm test` to run isolated tests. Run `node study.js` in a second terminal after first startup to see read-only queries and results. The SQLite experimental-feature warning on Node 24 is normal.

- **Storefront** at / creates a pending pickup using POST /api/pickup. Only IDs and quantities are saved in localStorage. Refresh restores the bag using current prices and stock. Customer details are not saved in the bag. A successful order clears it. The cashier has a separate tab-specific cart in sessionStorage.
- **Cashier** at /pos.html accepts a table or takeaway, with a simulated payment or a hold.
- **Management** at /admin.html shows seven-day sales by payment date. Orders lets you settle or cancel a pending order. In Inventory, choose Add product and save the details. New products appear first on the storefront and cashier screens within a few seconds. Use All items and clear the search if a filter hides one. A stock of zero shows Sold out.
- **Employees** at /admin.html#employees starts with five fictional staff. Choose Add employee and enter a name, role, start date and monthly pay in rupees. You can type a new role. This creates a payroll record only. It does not create a login. The starting pay is stored in paise and only later raises enter salary history. Select Raise salary, +10% or your own percentage or fixed rupee amount, then Review raise and Confirm raise. Changes persist. For a fresh rehearsal use the separate database option below.

### Employee changes

The two cards show active headcount and total monthly payroll. Query 12 in study.sql counts active rows and adds their current salaries. It excludes former employees and past pay amounts. Both cards update with the roster after a hire, removal, restoration or raise. Payroll is the current monthly salary commitment, with no proration or deductions.

In Employees, choose **Edit** to correct the name, role or start date. Pay changes use **Raise salary**, so each raise creates a salary history entry. **Remove** asks for confirmation and moves the employee to **Former employees**. Expand that list and choose **Restore** to undo a removal. The employee keeps the same ID, start date, salary and raise history.

PUT /api/payroll/:id updates the profile. DELETE /api/payroll/:id sets archived_at. POST /api/payroll/:id/restore clears it. The server compares the record shown in your dialog with the current row. If another device has changed it, reopen the dialog to review the latest details. Archived employees cannot receive raises. On older databases the app adds the nullable archived_at column without recreating employee or history rows.

## Persistence

The first launch creates data/ember.db with 12 products and sample tickets. Later launches keep changes. Stock means sellable portions. The seven-day window moves with the local calendar. To rehearse on a fresh database without touching your work, stop the server and use a new filename in PowerShell, e.g. `$env:EMBER_DB = 'data/rehearsal.db'` followed by `node server.js`. Use the same environment variable for study.js. Close that terminal to return to defaults.

## Code map

- api/index.js routes hosted requests. embedded.js handles snapshot storage. cloud.js installs the starter dataset and revision triggers. database.js handles local and libSQL transactions. public/sync.js checks for changes.
- server.js owns validation, routes, SQL queries and transactions. Only the public folder is served to browsers.
- schema.sql defines eight tables, two views, five explicit indexes and two salary triggers. seed.js adds example sales once. sessions.js controls access and login. payroll.js handles employee pay. public/payroll.js controls the salary dialog.
- public/index.html and public/pos.html share shop.js and shop.css. public/admin.html uses admin.js and admin.css.
- study.sql contains runnable SELECT examples, a query plan and a foreign-key check. Tests live in test/.
- Local assets include DM Sans and Anton with their license files. See ARTWORK.md for generated asset provenance.

The original name associated with a phone number is reused. Anonymous walk-ins do not count toward identified customers. A name alone creates a separate record per order. Product names in history reflect later edits, while sale prices stay fixed. Orders have one payment at most. Use cancellation on pending tickets only. Local staff login details are prefilled for demonstration. Do not expose this classroom build to a network.
