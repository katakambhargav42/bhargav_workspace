import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  for (const file of ['.env.local', '.env']) {
    const full = path.join(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
}

loadDotEnv();

const useLocal = process.argv.includes('--local');
const migrationsDir = path.join(process.cwd(), 'migrations');
const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

if (useLocal) {
  const dbPath = process.env.LOCAL_SQLITE_PATH || './data/workspace.db';
  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  for (const file of files) {
    const version = file.split('_')[0] ?? file;
    const existing = db.prepare('SELECT version FROM _migrations WHERE version = ?').get(version);
    if (existing) {
      console.log(`[migrate:local] ${file} already applied`);
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        version,
        file,
        new Date().toISOString(),
      );
      db.exec('COMMIT;');
      console.log(`[migrate:local] Applied ${file}`);
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
  process.exit(0);
}

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
const apiToken = process.env.CLOUDFLARE_D1_API_TOKEN;

if (!accountId || !databaseId || !apiToken) {
  console.error(
    'Missing CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, or CLOUDFLARE_D1_API_TOKEN. Use --local for local SQLite.',
  );
  process.exit(1);
}

const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`;

async function queryD1(sql, params = []) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiToken}`,
    },
    body: JSON.stringify({ sql, params }),
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(JSON.stringify(json.errors ?? json));
  }
  return json.result?.[0]?.results ?? [];
}

await queryD1(`
  CREATE TABLE IF NOT EXISTS _migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  );
`);

const applied = await queryD1('SELECT version FROM _migrations');
const appliedSet = new Set(applied.map((r) => r.version));

for (const file of files) {
  const version = file.split('_')[0] ?? file;
  if (appliedSet.has(version)) {
    console.log(`[migrate:d1] ${file} already applied`);
    continue;
  }
  const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('--'));
  for (const stmt of statements) {
    if (/^PRAGMA\s+/i.test(stmt)) continue;
    await queryD1(stmt);
  }
  await queryD1('INSERT INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)', [
    version,
    file,
    new Date().toISOString(),
  ]);
  console.log(`[migrate:d1] Applied ${file}`);
}
