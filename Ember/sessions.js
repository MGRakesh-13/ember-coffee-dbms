const { randomBytes, createHash, timingSafeEqual, scrypt } = require('node:crypto');
const derive = require('node:util').promisify(scrypt);
const cookieName = 'ember_payroll';
const sessionTime = 15 * 60 * 1000;
const demoKeyTime = 5 * 60 * 1000;

function jsonOnly(req, res, next) {
  if (!req.is('application/json')) {
    return res.status(415).json({ error: 'Send an application/json request.' });
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Send a JSON object.' });
  }
  const origin = req.get('origin');
  if (origin && origin !== `${req.protocol}://${req.get('host')}`) {
    return res.status(403).json({ error: 'Open the Ember website to continue.' });
  }
  next();
}

function getToken(req) {
  return (req.get('cookie') || '').match(/(?:^|;\s*)ember_payroll=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function isLoopback(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    /^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(req.get('host') || '');
}

function registerSessions(app, hosting = null) {
  const root = '/api/payroll';
  const client = hosting?.client;
  const sessions = new Map();
  const demoKeys = new Map();
  const loginAllowed = client ? req => req.secure || isLoopback(req) : isLoopback;
  const tokenHash = req => createHash('sha256').update(getToken(req) || '').digest('hex');
  if (!client) app.locals.db.exec(require('./cloud').changes);
  app.use('/api', (_req,res,next) => {
    res.set('Cache-Control','private, no-store');
    next();
  });
  app.get('/api/changes', async (req,res) => {
    const now = Date.now();
    const active = client
      ? 'EXISTS(SELECT 1 FROM staff_sessions WHERE token_hash=? AND expires_at>?)'
      : '?';
    const sql = `SELECT revision, CASE WHEN ${active} THEN
      (SELECT COUNT(*) FROM orders WHERE status='Pending') END AS pending FROM shop_revision WHERE id=1`;
    const row = client
      ? (await client.execute({sql,args:[tokenHash(req),now]})).rows[0]
      : app.locals.db.prepare(sql).get(Number(sessions.get(getToken(req)) > now));
    const date = new Date(now + (client ? 330 : -new Date().getTimezoneOffset()) * 60000);
    res.json({revision: date.toISOString().slice(0,10) + '-' + row.revision, pending:row.pending});
  });

  async function refreshSession(req, res) {
    const background = req.get('X-Ember-Background') === '1' ||
      (hosting?.readOnlyGet && ['GET','HEAD'].includes(req.method));
    if (client) {
      if (!getToken(req)) return false;
      const hash = tokenHash(req);
      const now = Date.now();
      const result = await client.execute({
        sql:'SELECT expires_at FROM staff_sessions WHERE token_hash=? AND expires_at>?',
        args:[hash,now]
      });
      if (!result.rows.length) return false;
      if (!background && result.rows[0].expires_at < now + sessionTime - 60000) {
        const updated = await client.execute({
          sql:'UPDATE staff_sessions SET expires_at=? WHERE token_hash=? AND expires_at>?',
          args:[now + sessionTime,hash,now]
        });
        if (!updated.rowsAffected) return false;
        res.cookie(cookieName, getToken(req), { ...cookieOptions(req), maxAge:sessionTime });
      }
      return true;
    }
    const token = getToken(req);
    const expires = sessions.get(token);
    if (!expires || expires <= Date.now()) {
      sessions.delete(token);
      return false;
    }
    if (!background) writeSession(req, res, token);
    return true;
  }

  function cookieOptions(req) {
    return { path: '/', httpOnly: true, sameSite: 'strict', secure: req.secure };
  }

  function beginSession(req, res) {
    sessions.delete(getToken(req));
    const now = Date.now();
    for (const [token, expiry] of sessions) {
      if (expiry <= now) sessions.delete(token);
    }
    const token = randomBytes(32).toString('hex');
    writeSession(req, res, token);
  }

  function writeSession(req, res, token) {
    sessions.set(token, Date.now() + sessionTime);
    res.cookie(cookieName, token, { ...cookieOptions(req), maxAge: sessionTime });
  }

  app.get('/api/demo-login', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!loginAllowed(req) || req.get('sec-fetch-site') === 'cross-site') {
      return res.status(403).json({ error: 'Demo sign-in is only available on this computer.' });
    }
    if (client) return res.json({username:'owner', staffPasswordRequired:true});
    const now = Date.now();
    for (const [key, expiry] of demoKeys) {
      if (expiry <= now) demoKeys.delete(key);
    }
    if (demoKeys.size >= 100) {
      return res.status(429).json({ error: 'Wait a few minutes before opening another demo sign-in.' });
    }
    const password = randomBytes(16).toString('hex');
    demoKeys.set(password, now + demoKeyTime);
    res.json({ username: 'owner', password });
  });

  app.use(root, (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.post(root + '/unlock', jsonOnly, async (req, res) => {
    if (!loginAllowed(req)) return res.status(403).json({ error: 'Open the Ember demo to sign in.' });
    const { username, password } = req.body;
    if (client) {
      const [salt, expected] = (hosting.staffHash || '').split('.');
      if (!salt || !/^[a-f0-9]{64}$/.test(expected || '')) {
        return res.status(503).json({error:'Staff access has not been configured.'});
      }
      if (username !== 'owner' || typeof password !== 'string' || password.length > 128 ||
          !timingSafeEqual(await derive(password,salt,32), Buffer.from(expected,'hex'))) {
        return res.status(401).json({error:'Incorrect staff username or password.'});
      }
      const token = randomBytes(32).toString('hex');
      const now = Date.now();
      await client.batch([
        {sql:'DELETE FROM staff_sessions WHERE expires_at<=? OR token_hash=?',args:[now,tokenHash(req)]},
        {sql:'INSERT INTO staff_sessions VALUES(?,?)',args:[createHash('sha256').update(token).digest('hex'),now+sessionTime]}
      ],'write');
      res.cookie(cookieName,token,{...cookieOptions(req),maxAge:sessionTime});
      return res.json({ok:true});
    }
    const expires = demoKeys.get(password);
    if (username !== 'owner' || !expires || expires <= Date.now()) {
      return res.status(401).json({ error: 'This demo credential is invalid. Reload the login page for a new one.' });
    }
    demoKeys.delete(password);
    beginSession(req, res);
    res.json({ ok: true });
  });

  app.post(root + '/lock', jsonOnly, async (req, res) => {
    if (client) await client.execute({sql:'DELETE FROM staff_sessions WHERE token_hash=?',args:[tokenHash(req)]});
    sessions.delete(getToken(req));
    res.clearCookie(cookieName, cookieOptions(req));
    res.json({ ok: true });
  });

  return async function requireStaffSession(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (['/', '/index.html', '/shop.js', '/sync.js', '/shop.css', '/login.html', '/login.js', '/login.css', '/favicon.ico'].includes(req.path)) return next();
    }
    res.set('Cache-Control', 'no-store');

    if (!client && await refreshSession(req, res)) return next();
    if (req.method === 'GET' && req.path === '/api/menu') return next();
    if (req.method === 'POST' && req.path === '/api/pickup') return next();
    if (client && await refreshSession(req, res)) return next();
    if (/^\/api(?:\/|$)/i.test(req.path) || !['GET', 'HEAD'].includes(req.method)) {
      return res.status(401).json({ error: 'Sign in to use Ember Coffee.' });
    }
    res.redirect('/login.html?next=' + encodeURIComponent(req.originalUrl));
  };
}

module.exports = { registerSessions, jsonOnly };
