// Run after the first server start. This connection cannot modify the data.
const {DatabaseSync} = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const file = process.env.EMBER_DB || path.join(__dirname, 'data', 'ember.db')
if (!fs.existsSync(file)) {
  console.error('Run npm start first to create the demo database.')
  process.exit(1)
}
const db = new DatabaseSync(file,{readOnly:true})
const queries = fs.readFileSync(path.join(__dirname,'study.sql'),'utf8')
for (const sql of queries.split(';').filter(s=>s.trim())) {
  console.log(sql.trim())
  console.table(db.prepare(sql).all())
}
db.close()
