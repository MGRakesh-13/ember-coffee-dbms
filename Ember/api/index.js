const { createClient } = require('@libsql/client/web');
const { initializeCloud } = require('../cloud');
const {createApp}=require('../server')
const express=require('express')
const web=express()
web.disable('x-powered-by')
web.set('trust proxy',1)
process.env.TZ='Asia/Kolkata'

let startup;
async function connect() {
  const { TURSO_DATABASE_URL:url, TURSO_AUTH_TOKEN:authToken, EMBER_STAFF_HASH:staffHash } = process.env;
  if (!url || !authToken || !staffHash) throw Error('Missing shop configuration');
  const client = createClient({url,authToken});
  try {
    await initializeCloud(client);
    return createApp(null,{client,staffHash});
  } catch (error) {
    client.close();
    throw error;
  }
}

web.use(async(req,res)=>{
  res.set('Cache-Control','private, no-store')
  if(req.get('sec-fetch-site')==='cross-site' || (req.get('origin') && req.get('origin')!==`https://${req.get('host')}`)){
    return res.status(403).json({error:'Use the Ember site to access this demo.'})
  }
  const endpoint=new URL(req.url,'https://demo.invalid')
  const route=endpoint.pathname.startsWith('/api/') && endpoint.pathname!=='/api/index'
    ? endpoint.pathname : '/api/'+(endpoint.searchParams.get('path')||'')
  if(!/^\/api\/(?:changes|demo-login|menu|pickup|session|orders(?:\/\d+)?|products(?:\/\d+)?|dashboard|payroll(?:\/(?:unlock|lock|\d+(?:\/(?:raise|restore))?))?)$/.test(route)){
    return res.status(404).json({error:'Unknown route.'})
  }

  try {
    req.url = route;
    if (!process.env.TURSO_DATABASE_URL && !process.env.TURSO_AUTH_TOKEN) {
      return await require('../embedded').serveEmbedded(req,res,process.env.EMBER_STAFF_HASH);
    }
    startup ??= connect().catch(err => { startup = null; throw err });
    const app = await startup;
    app(req,res);
  } catch (error) {
    console.error('Shop unavailable',error.code || error.name);
    res.status(503).json({error:'The shop database is unavailable. Please retry shortly.'});
  }
});
module.exports = web;
