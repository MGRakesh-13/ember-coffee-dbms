// Classroom deployment using Turso's embedded libSQL engine. The private
// object is the durable version. A temporary file is never shared by requests.
const { get, put, head, BlobPreconditionFailedError } = require('@vercel/blob');
const { createClient } = require('@libsql/client/sqlite3');
const { mkdtempSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { createApp } = require('./server');
const { initializeCloud } = require('./cloud');
const { upgradePayroll } = require('./payroll');

const key = process.env.VERCEL_ENV === 'production'
  ? 'ember/shared-v1.db' : 'ember/shared-preview-v1.db';
let cached;
async function load() {
  const prior = cached;
  const data = await get(key, { access:'private', useCache:false, ifNoneMatch:prior?.etag });
  if (!data) return null;
  if (data.statusCode === 304) return prior;
  const snapshot = { bytes:Buffer.from(await new Response(data.stream).arrayBuffer()), etag:data.blob.etag };
  cached = snapshot;
  return snapshot;
}

async function serveEmbedded(req, res, staffHash, retry = false) {
  if (!staffHash) throw Error('Missing login verifier');
  const read = req.method === 'GET' || req.method === 'HEAD';
  // Read the write precondition before reading the file. A newer writer
  // between these requests can cause a retry, never a lost update.
  const meta = read ? null : await head(key).catch(error => {
    if (error.name === 'BlobNotFoundError') return null;
    throw error;
  });
  const previous = await load();
  if (previous && !read && !meta?.etag) {
    return res.status(409).json({error:'The shop just opened. Please retry.'});
  }
  const dir = mkdtempSync(join(tmpdir(),'ember-'));
  const file = join(dir,'store.db');
  let client;
  function cleanup() {
    client?.close();
    client = null;
    rmSync(dir,{recursive:true,force:true});
  }
  try {
    if (previous) writeFileSync(file,previous.bytes);
    client = createClient({url:pathToFileURL(file).href});
    await client.execute('PRAGMA foreign_keys=ON');
    if (previous) await upgradePayroll(client);
    if (!previous) {
      if (retry) throw Error('Cannot verify the initial shop');
      await initializeCloud(client);
      const bytes = readFileSync(file);
      try {
        await put(key,bytes,{access:'private',addRandomSuffix:false,allowOverwrite:false});
      } catch (error) {
        if (!(await load())) throw error;
        cleanup();
        return serveEmbedded(req,res,staffHash,true);
      }
      if (!read) {
        cleanup();
        return serveEmbedded(req,res,staffHash,true);
      }
    }
    // Read-only polling never writes to storage. Staff mutations can renew
    // the session inside the same guarded write.
    const app = createApp(null,{client,staffHash,readOnlyGet:true});
    const send = res.json.bind(res);
    res.json = async payload => {
      try {
        client.close();
        client = null;
        if (!read && res.statusCode < 400) {
          const bytes = readFileSync(file);
          if (bytes.length > 8*1024*1024) throw Error('Demo storage limit');
          await put(key,bytes,{access:'private',addRandomSuffix:false,allowOverwrite:true,ifMatch:meta.etag});
          cached = undefined;
        }
      } catch (error) {
        res.removeHeader('Set-Cookie');
        if (error instanceof BlobPreconditionFailedError) {
          res.status(409);
          return send({error:'Another device saved a change first. Check the latest data and retry.'});
        }
        console.error('Commit failed',error.name,error.code);
        res.status(503);
        return send({error:'The change could not be saved. Check the latest data before retrying.'});
      } finally {
        cleanup();
      }
      return send(payload);
    };
    app(req,res);
  } catch (error) {
    cleanup();
    throw error;
  }
}

module.exports = { serveEmbedded };
