import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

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
const accessKeyId = process.env.R2_PRIVATE_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_PRIVATE_SECRET_ACCESS_KEY;

if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
  console.error('Missing R2_ACCOUNT_ID or R2_PRIVATE_* credentials.');
  process.exit(1);
}

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle: true,
});

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(process.cwd(), 'backups', stamp);
fs.mkdirSync(outDir, { recursive: true });

const manifest = {
  exportedAt: new Date().toISOString(),
  bucket,
  objects: [],
};

let continuationToken;
do {
  const list = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      ContinuationToken: continuationToken,
    }),
  );

  for (const item of list.Contents ?? []) {
    if (!item.Key || item.Key.startsWith('staging/')) continue;
    const safeRel = item.Key.replace(/\.\./g, '_');
    const dest = path.join(outDir, 'objects', safeRel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    const obj = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: item.Key }));
    const hash = crypto.createHash('sha256');
    const writeStream = fs.createWriteStream(dest);
    for await (const chunk of obj.Body) {
      hash.update(chunk);
      writeStream.write(chunk);
    }
    await new Promise((resolve, reject) => {
      writeStream.end(resolve);
      writeStream.on('error', reject);
    });

    const sha256 = hash.digest('hex');
    manifest.objects.push({
      key: item.Key,
      size: item.Size ?? 0,
      sha256,
    });
    console.log(`[backup] ${item.Key} (${sha256.slice(0, 12)})`);
  }

  continuationToken = list.IsTruncated ? list.NextContinuationToken : undefined;
} while (continuationToken);

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`[backup] Completed ${manifest.objects.length} objects to ${outDir}`);
