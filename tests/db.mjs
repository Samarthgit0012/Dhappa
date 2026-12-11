// Test helper: starts a throwaway Postgres, loads the shim and the migrations.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function pgBin() {
  const base = '/usr/lib/postgresql';
  if (!existsSync(base)) return '';
  const v = readdirSync(base).sort((a, b) => Number(b) - Number(a))[0];
  return join(base, v, 'bin');
}

// Uses DATABASE_URL (CI) if set, otherwise creates a local cluster.
export async function startDb() {
  let stop = () => {};
  let url = process.env.DATABASE_URL;
  if (!url) {
    const dir = mkdtempSync(join(tmpdir(), 'dhappa-pg-'));
    const port = 55000 + Math.floor(Math.random() * 900);
    const bin = pgBin();
    const asRoot = userInfo().uid === 0;
    if (asRoot) chmodSync(dir, 0o777);
    const run = (cmd, args) =>
      asRoot
        ? execFileSync('su', ['postgres', '-c', [join(bin, cmd), ...args].map((a) => `'${a}'`).join(' ')], { stdio: 'pipe' })
        : execFileSync(join(bin, cmd), args, { stdio: 'pipe' });
    run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '--auth=trust']);
    run('pg_ctl', ['-D', join(dir, 'data'), '-o', `-p ${port} -k ${dir}`, '-l', join(dir, 'log'), '-w', 'start']);
    stop = () => run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'immediate', 'stop']);
    url = `postgres://postgres@127.0.0.1:${port}/postgres`;
  }
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  const name = `dhappa_test_${process.pid}_${Date.now()}`;
  await admin.query(`create database ${name}`);
  await admin.end();
  const dbUrl = new URL(url);
  dbUrl.pathname = `/${name}`;

  const pool = new pg.Pool({ connectionString: dbUrl.toString(), max: 30 });
  await pool.query(readFileSync(join(root, 'tests/supabase-shim.sql'), 'utf8'));
  const dir = join(root, 'supabase/migrations');
  for (const file of readdirSync(dir).sort()) {
    if (file.includes('cleanup_job')) continue; // needs pg_cron
    await pool.query(readFileSync(join(dir, file), 'utf8'));
  }
  return { pool, stop: async () => { await pool.end(); stop(); } };
}

const SIGNATURES = new Map();

// Calls a public function exactly as PostgREST would for a signed-in user.
export async function rpc(pool, userId, fn, args = {}) {
  if (!/^[a-z_]+$/.test(fn)) throw new Error('bad function name');
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId })]);
    await client.query('set local role authenticated');
    const keys = Object.keys(args);
    keys.forEach((k) => { if (!/^[a-z_]+$/.test(k)) throw new Error('bad argument name'); });
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
    const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    const res = await client.query(`select public.${fn}(${list}) as r`, values);
    await client.query('commit');
    return res.rows[0].r;
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}
