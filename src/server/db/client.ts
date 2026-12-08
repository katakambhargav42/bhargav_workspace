import fs from 'node:fs';
import path from 'node:path';
import {
  isD1RestConfigured,
  isD1WorkerConfigured,
  isLocalSqliteAllowed,
  parseEnv,
} from '@/lib/env';

export interface DbExecuteResult {
  changes: number;
  lastRowId: number;
}

export interface DbHealthStatus {
  ok: boolean;
  mode: 'd1-rest' | 'd1-worker' | 'local-sqlite' | 'unconfigured';
  latencyMs: number;
  error?: string;
}

export interface DbClient {
  readonly mode: 'd1-rest' | 'd1-worker' | 'local-sqlite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<DbExecuteResult>;
  batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void>;
  healthCheck(): Promise<DbHealthStatus>;
}

interface D1RestQueryResponse<T> {
  success: boolean;
  errors?: Array<{ code: number; message: string }>;
  result?: Array<{
    success: boolean;
    results?: T[];
    meta?: {
      changes?: number;
      last_row_id?: number;
    };
  }>;
}

const D1_TIMEOUT_MS = 10_000;
const D1_MAX_RETRIES = 2;

function normalizeParam(value: unknown): string | number | boolean | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

class CloudflareD1RestClient implements DbClient {
  readonly mode = 'd1-rest' as const;

  constructor(
    private readonly accountId: string,
    private readonly databaseId: string,
    private readonly apiToken: string,
  ) {}

  private get endpoint(): string {
    return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.accountId)}/d1/database/${encodeURIComponent(this.databaseId)}/query`;
  }

  private async request<T>(body: unknown): Promise<D1RestQueryResponse<T>> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= D1_MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), D1_TIMEOUT_MS);

      try {
        const response = await fetch(this.endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiToken}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
          cache: 'no-store',
        });

        clearTimeout(timeout);

        if ((response.status === 429 || response.status >= 500) && attempt < D1_MAX_RETRIES) {
          const retryAfter = Number(response.headers.get('retry-after') ?? '1');
          await new Promise((r) => setTimeout(r, Math.min(3000, Math.max(250, retryAfter * 1000))));
          continue;
        }

        const payload = (await response.json()) as D1RestQueryResponse<T>;
        if (!response.ok || !payload.success) {
          const message =
            payload.errors?.map((e) => `${e.code}: ${e.message}`).join('; ') ||
            `Cloudflare D1 HTTP ${response.status}`;
          throw new Error(message);
        }
        return payload;
      } catch (err) {
        clearTimeout(timeout);
        lastError = err instanceof Error ? err : new Error('D1 REST request failed');
        if (attempt < D1_MAX_RETRIES) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
      }
    }

    throw lastError ?? new Error('Cloudflare D1 request failed');
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const payload = await this.request<T>({
      sql,
      params: params.map(normalizeParam),
    });
    return payload.result?.[0]?.results ?? [];
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<DbExecuteResult> {
    const payload = await this.request({
      sql,
      params: params.map(normalizeParam),
    });
    const meta = payload.result?.[0]?.meta;
    return {
      changes: meta?.changes ?? 0,
      lastRowId: meta?.last_row_id ?? 0,
    };
  }

  async batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void> {
    if (statements.length === 0) return;
    // Cloudflare D1 REST API supports a batch array of { sql, params } objects.
    const batchPayload = statements.map((s) => ({
      sql: s.sql,
      params: (s.params ?? []).map(normalizeParam),
    }));
    await this.request({ batch: batchPayload });
  }

  async healthCheck(): Promise<DbHealthStatus> {
    const started = Date.now();
    try {
      await this.query('SELECT 1 AS ok');
      return {
        ok: true,
        mode: this.mode,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        mode: this.mode,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'D1 health check failed',
      };
    }
  }
}

class CloudflareD1WorkerClient implements DbClient {
  readonly mode = 'd1-worker' as const;

  constructor(
    private readonly workerUrl: string,
    private readonly workerToken: string,
  ) {}

  private async post<T>(pathSuffix: string, body: unknown): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), D1_TIMEOUT_MS);
    try {
      const url = new URL(pathSuffix, this.workerUrl).toString();
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.workerToken}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`D1 Worker HTTP ${response.status}`);
      }
      return (await response.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.post<{ results?: T[] }>('/query', {
      sql,
      params: params.map(normalizeParam),
    });
    return res.results ?? [];
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows[0] ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<DbExecuteResult> {
    const res = await this.post<{ changes?: number; lastRowId?: number }>('/execute', {
      sql,
      params: params.map(normalizeParam),
    });
    return {
      changes: res.changes ?? 0,
      lastRowId: res.lastRowId ?? 0,
    };
  }

  async batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void> {
    if (statements.length === 0) return;
    await this.post('/batch', {
      statements: statements.map((s) => ({
        sql: s.sql,
        params: (s.params ?? []).map(normalizeParam),
      })),
    });
  }

  async healthCheck(): Promise<DbHealthStatus> {
    const started = Date.now();
    try {
      await this.query('SELECT 1 AS ok');
      return { ok: true, mode: this.mode, latencyMs: Date.now() - started };
    } catch (err) {
      return {
        ok: false,
        mode: this.mode,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'D1 worker health check failed',
      };
    }
  }
}

type SqliteDbInstance = {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
};

class LocalSqliteClient implements DbClient {
  readonly mode = 'local-sqlite' as const;
  private dbPromise: Promise<SqliteDbInstance> | null = null;
  private migrationsRan = false;

  constructor(private readonly dbPath: string) {}

  private async getDb(): Promise<SqliteDbInstance> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        if (this.dbPath !== ':memory:') {
          fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
        }
        const sqliteModule = await import('node:sqlite');
        const db = new sqliteModule.DatabaseSync(this.dbPath) as unknown as SqliteDbInstance;
        db.exec('PRAGMA foreign_keys = ON;');
        db.exec('PRAGMA busy_timeout = 5000;');
        if (this.dbPath !== ':memory:') {
          db.exec('PRAGMA journal_mode = WAL;');
        }
        return db;
      })();
    }

    const db = await this.dbPromise;
    if (!this.migrationsRan) {
      this.migrationsRan = true;
      await applyLocalMigrations(db);
    }
    return db;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const db = await this.getDb();
    const stmt = db.prepare(sql);
    const normalized = params.map(normalizeParam);
    return stmt.all(...normalized) as T[];
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T | null> {
    const db = await this.getDb();
    const stmt = db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const row = stmt.get(...normalized);
    return (row as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<DbExecuteResult> {
    const db = await this.getDb();
    const stmt = db.prepare(sql);
    const normalized = params.map(normalizeParam);
    const info = stmt.run(...normalized);
    return {
      changes: Number(info.changes ?? 0),
      lastRowId: Number(info.lastInsertRowid ?? 0),
    };
  }

  async batch(statements: Array<{ sql: string; params?: unknown[] }>): Promise<void> {
    if (statements.length === 0) return;
    const db = await this.getDb();
    db.exec('BEGIN IMMEDIATE;');
    try {
      for (const s of statements) {
        const stmt = db.prepare(s.sql);
        const normalized = (s.params ?? []).map(normalizeParam);
        stmt.run(...normalized);
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }

  async healthCheck(): Promise<DbHealthStatus> {
    const started = Date.now();
    try {
      await this.query('SELECT 1 AS ok');
      return { ok: true, mode: this.mode, latencyMs: Date.now() - started };
    } catch (err) {
      return {
        ok: false,
        mode: this.mode,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Local SQLite check failed',
      };
    }
  }
}

async function applyLocalMigrations(db: SqliteDbInstance): Promise<void> {
  const migrationsDir = path.join(process.cwd(), 'migrations');
  if (!fs.existsSync(migrationsDir)) return;

  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      version TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const version = file.split('_')[0] ?? file;
    const existing = db.prepare('SELECT version FROM _migrations WHERE version = ?').get(version);
    if (existing) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(sql);
      db.prepare('INSERT OR IGNORE INTO _migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        version,
        file,
        new Date().toISOString(),
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }
  }
}

let cachedClient: DbClient | null = null;
let cachedModeKey: string | null = null;

export function getDbClient(): DbClient {
  if (cachedClient && cachedModeKey?.startsWith('test:')) {
    return cachedClient;
  }

  const env = parseEnv();

  if (isD1WorkerConfigured(env)) {
    const key = `worker:${env.CLOUDFLARE_D1_WORKER_URL}`;
    if (cachedClient && cachedModeKey === key) return cachedClient;
    cachedClient = new CloudflareD1WorkerClient(
      env.CLOUDFLARE_D1_WORKER_URL!,
      env.CLOUDFLARE_D1_WORKER_TOKEN!,
    );
    cachedModeKey = key;
    return cachedClient;
  }

  if (isD1RestConfigured(env)) {
    const key = `rest:${env.CLOUDFLARE_ACCOUNT_ID}:${env.CLOUDFLARE_D1_DATABASE_ID}`;
    if (cachedClient && cachedModeKey === key) return cachedClient;
    cachedClient = new CloudflareD1RestClient(
      env.CLOUDFLARE_ACCOUNT_ID!,
      env.CLOUDFLARE_D1_DATABASE_ID!,
      env.CLOUDFLARE_D1_API_TOKEN!,
    );
    cachedModeKey = key;
    return cachedClient;
  }

  if (isLocalSqliteAllowed(env)) {
    const sqlitePath = env.LOCAL_SQLITE_PATH ?? './data/workspace.db';
    const key = `sqlite:${sqlitePath}`;
    if (cachedClient && cachedModeKey === key) return cachedClient;
    cachedClient = new LocalSqliteClient(sqlitePath);
    cachedModeKey = key;
    return cachedClient;
  }

  throw new Error(
    'Database is not configured. Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, and CLOUDFLARE_D1_API_TOKEN.',
  );
}

export function isDatabaseAvailable(): boolean {
  const env = parseEnv();
  return isD1WorkerConfigured(env) || isD1RestConfigured(env) || isLocalSqliteAllowed(env);
}

export function createTestDbClient(dbPath = ':memory:'): DbClient {
  return new LocalSqliteClient(dbPath);
}

export function setDbClientForTests(client: DbClient | null): void {
  cachedClient = client;
  cachedModeKey = client ? `test:${Date.now()}` : null;
}
