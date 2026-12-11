// A stand-in for Supabase (anonymous auth + RPC) on a local Postgres, for browser tests.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { startDb, rpc } from './db.mjs';

const db = await startDb();
const PORT = Number(process.env.PORT || 54321);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

function session(id) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated' })}.${b64('x')}`,
    token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: id, user,
  };
}

const server = createServer(async (req, res) => {
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'content-type': 'application/json',
  };
  const send = (status, body) => { res.writeHead(status, headers); res.end(body === undefined ? '' : JSON.stringify(body)); };
  if (req.method === 'OPTIONS') return send(204);
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/auth/v1/signup') {
      const id = randomUUID();
      await db.pool.query('insert into auth.users (id) values ($1)', [id]);
      return send(200, session(id));
    }
    if (url.pathname === '/auth/v1/token') return send(200, session(body.refresh_token));
    if (url.pathname.startsWith('/auth/v1/')) return send(204);
    if (url.pathname === '/test/forward') {
      const i = `interval '${Number(body.seconds)} seconds'`;
      const where = 'where game_id = (select id from game.games where code = $1)';
      await db.pool.query(`update game.games set started_at = started_at - ${i}, hunt_starts_at = hunt_starts_at - ${i},
        ends_at = ends_at - ${i}, next_ping_at = next_ping_at - ${i} where code = $1`, [body.code]);
      await db.pool.query(`update game.players set outside_since = outside_since - ${i}, caught_at = caught_at - ${i} ${where}`, [body.code]);
      await db.pool.query(`update game.events set at = at - ${i} ${where}`, [body.code]);
      await db.pool.query(`update game.tracks set at = at - ${i} ${where}`, [body.code]);
      return send(200, {});
    }
    const fn = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
    if (fn) {
      const token = (req.headers.authorization || '').split(' ')[1] || '';
      const sub = JSON.parse(Buffer.from(token.split('.')[1] || 'e30', 'base64url').toString()).sub;
      if (!sub) return send(401, { message: 'no session' });
      const result = await rpc(db.pool, sub, fn, body);
      return result === '' ? send(204) : send(200, result);
    }
    send(404, { message: 'not found' });
  } catch (e) {
    send(400, { code: e.code, message: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`fake supabase on ${PORT}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => { server.close(); await db.stop().catch(() => {}); process.exit(0); });
}
