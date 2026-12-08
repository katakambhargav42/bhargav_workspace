import fs from 'node:fs';
import path from 'node:path';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

function loadDotEnv() {
  for (const file of ['.env.local', '.env']) {
    const full = path.join(process.cwd(), file);
    if (!fs.existsSync(full)) continue;
    for (const line of fs.readFileSync(full, 'utf8').split(/\r?\n/)) {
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

const accountId = process.env.R2_ACCOUNT_ID;
const bucket = process.env.R2_PRIVATE_BUCKET;
const keyId = process.env.R2_PRIVATE_ACCESS_KEY_ID;
const secret = process.env.R2_PRIVATE_SECRET_ACCESS_KEY;

if (!accountId || !bucket || !keyId || !secret) {
  console.error('Missing R2_ACCOUNT_ID or R2_PRIVATE_* variables.');
  process.exit(1);
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: keyId, secretAccessKey: secret },
  forcePathStyle: true,
});

const r2Objects = new Map();
let token;
do {
  const res = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
  for (const obj of res.Contents ?? []) {
    if (obj.Key) r2Objects.set(obj.Key, Number(obj.Size ?? 0));
  }
  token = res.IsTruncated ? res.NextContinuationToken : undefined;
} while (token);

let dbRows = [];
if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_D1_DATABASE_ID && process.env.CLOUDFLARE_D1_API_TOKEN) {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${process.env.CLOUDFLARE_D1_DATABASE_ID}/query`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.CLOUDFLARE_D1_API_TOKEN}`,
    },
    body: JSON.stringify({ sql: 'SELECT object_key, size_bytes FROM file_versions' }),
  });
  const json = await res.json();
  dbRows = json.result?.[0]?.results ?? [];
} else {
  const { DatabaseSync } = await import('node:sqlite');
  const dbPath = process.env.LOCAL_SQLITE_PATH || './data/workspace.db';
  const db = new DatabaseSync(dbPath);
  dbRows = db.prepare('SELECT object_key, size_bytes FROM file_versions').all();
}

const dbKeys = new Set(dbRows.map((r) => r.object_key));
const orphanR2 = [...r2Objects.keys()].filter((k) => !dbKeys.has(k));
const missingR2 = [...dbKeys].filter((k) => !r2Objects.has(k));

console.log(JSON.stringify({
  r2ObjectCount: r2Objects.size,
  dbVersionCount: dbKeys.size,
  orphanR2Keys: orphanR2,
  missingR2Keys: missingR2,
}, null, 2));
