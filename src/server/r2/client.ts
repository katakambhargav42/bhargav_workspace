import crypto from 'node:crypto';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  isR2PrivateConfigured,
  isR2PublicConfigured,
  parseEnv,
} from '@/lib/env';
import {
  PRESIGNED_DOWNLOAD_TTL_SECONDS,
  PRESIGNED_UPLOAD_TTL_SECONDS,
} from '@/lib/constants';
import { isValidObjectKey } from './validation';

export type BucketRole = 'private' | 'public';

interface BucketConfig {
  bucketName: string;
  client: S3Client;
}

function getBucketConfig(role: BucketRole): BucketConfig {
  const env = parseEnv();

  if (!env.R2_ACCOUNT_ID) {
    throw new Error('R2_ACCOUNT_ID is not configured.');
  }

  const endpoint = `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

  if (role === 'private') {
    if (!isR2PrivateConfigured(env)) {
      throw new Error('Private R2 bucket credentials are not configured.');
    }
    return {
      bucketName: env.R2_PRIVATE_BUCKET!,
      client: new S3Client({
        region: 'auto',
        endpoint,
        credentials: {
          accessKeyId: env.R2_PRIVATE_ACCESS_KEY_ID!,
          secretAccessKey: env.R2_PRIVATE_SECRET_ACCESS_KEY!,
        },
        forcePathStyle: true,
      }),
    };
  }

  if (!isR2PublicConfigured(env)) {
    throw new Error('Publication R2 bucket credentials are not configured.');
  }

  return {
    bucketName: env.R2_PUBLIC_BUCKET!,
    client: new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: env.R2_PUBLIC_ACCESS_KEY_ID!,
        secretAccessKey: env.R2_PUBLIC_SECRET_ACCESS_KEY!,
      },
      forcePathStyle: true,
    }),
  };
}

export async function createPresignedUploadUrl(params: {
  role: BucketRole;
  key: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds?: number;
}): Promise<{ uploadUrl: string; bucketName: string; expiresAt: string }> {
  if (!isValidObjectKey(params.key)) {
    throw new Error('Invalid object key for presigned upload.');
  }

  const { bucketName, client } = getBucketConfig(params.role);
  const ttl = params.expiresInSeconds ?? PRESIGNED_UPLOAD_TTL_SECONDS;
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: params.key,
    ContentType: params.contentType,
    ContentLength: params.contentLength,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn: ttl });
  return {
    uploadUrl,
    bucketName,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export async function createPresignedDownloadUrl(params: {
  role: BucketRole;
  key: string;
  filename: string;
  inline?: boolean;
  expiresInSeconds?: number;
}): Promise<{ downloadUrl: string; expiresAt: string }> {
  if (!isValidObjectKey(params.key)) {
    throw new Error('Invalid object key for presigned download.');
  }

  const { bucketName, client } = getBucketConfig(params.role);
  const ttl = params.expiresInSeconds ?? PRESIGNED_DOWNLOAD_TTL_SECONDS;
  const safeFilename = params.filename.replace(/["\\\r\n]/g, '_');
  const disposition = params.inline
    ? `inline; filename="${safeFilename}"`
    : `attachment; filename="${safeFilename}"`;

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: params.key,
    ResponseContentDisposition: disposition,
  });

  const downloadUrl = await getSignedUrl(client, command, { expiresIn: ttl });
  return {
    downloadUrl,
    expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
  };
}

export async function headR2Object(role: BucketRole, key: string): Promise<{
  exists: boolean;
  contentLength: number;
  contentType?: string;
  etag?: string;
}> {
  if (!isValidObjectKey(key)) {
    throw new Error('Invalid object key.');
  }
  const { bucketName, client } = getBucketConfig(role);
  try {
    const res = await client.send(new HeadObjectCommand({ Bucket: bucketName, Key: key }));
    return {
      exists: true,
      contentLength: Number(res.ContentLength ?? 0),
      contentType: res.ContentType,
      etag: res.ETag,
    };
  } catch (err) {
    const code = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === 404) {
      return { exists: false, contentLength: 0 };
    }
    throw err;
  }
}

export async function readR2ObjectPrefix(
  role: BucketRole,
  key: string,
  maxBytes = 8192,
): Promise<Uint8Array> {
  const { bucketName, client } = getBucketConfig(role);
  const res = await client.send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: key,
      Range: `bytes=0-${Math.max(0, maxBytes - 1)}`,
    }),
  );

  if (!res.Body) return new Uint8Array(0);
  return await res.Body.transformToByteArray();
}

export async function computeR2ObjectSha256(role: BucketRole, key: string): Promise<string> {
  const { bucketName, client } = getBucketConfig(role);
  const res = await client.send(
    new GetObjectCommand({
      Bucket: bucketName,
      Key: key,
    }),
  );

  if (!res.Body) {
    throw new Error('Empty R2 object body while computing checksum.');
  }

  const hash = crypto.createHash('sha256');
  const stream = res.Body as AsyncIterable<Uint8Array>;
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

export async function copyR2Object(params: {
  sourceRole: BucketRole;
  sourceKey: string;
  destRole: BucketRole;
  destKey: string;
  contentType?: string;
}): Promise<void> {
  if (!isValidObjectKey(params.sourceKey) || !isValidObjectKey(params.destKey)) {
    throw new Error('Invalid object key for copy operation.');
  }
  const source = getBucketConfig(params.sourceRole);
  const dest = getBucketConfig(params.destRole);
  const encodedCopySource = `${source.bucketName}/${params.sourceKey
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/')}`;

  await dest.client.send(
    new CopyObjectCommand({
      Bucket: dest.bucketName,
      Key: params.destKey,
      CopySource: encodedCopySource,
      ContentType: params.contentType,
      MetadataDirective: params.contentType ? 'REPLACE' : 'COPY',
    }),
  );
}

export async function deleteR2Object(role: BucketRole, key: string): Promise<void> {
  if (!isValidObjectKey(key)) return;
  const { bucketName, client } = getBucketConfig(role);
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucketName,
      Key: key,
    }),
  );
}

export async function listR2Objects(
  role: BucketRole,
  prefix?: string,
  maxKeys = 1000,
): Promise<Array<{ key: string; size: number; lastModified?: string }>> {
  const { bucketName, client } = getBucketConfig(role);
  const items: Array<{ key: string; size: number; lastModified?: string }> = [];
  let continuationToken: string | undefined;

  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        Prefix: prefix,
        MaxKeys: Math.min(1000, maxKeys - items.length),
        ContinuationToken: continuationToken,
      }),
    );

    for (const obj of res.Contents ?? []) {
      if (obj.Key) {
        items.push({
          key: obj.Key,
          size: Number(obj.Size ?? 0),
          lastModified: obj.LastModified?.toISOString(),
        });
      }
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken && items.length < maxKeys);

  return items;
}

export async function checkR2Health(role: BucketRole): Promise<{
  ok: boolean;
  bucketName: string;
  latencyMs: number;
  error?: string;
}> {
  const started = Date.now();
  try {
    const { bucketName, client } = getBucketConfig(role);
    await client.send(
      new ListObjectsV2Command({
        Bucket: bucketName,
        MaxKeys: 1,
      }),
    );
    return {
      ok: true,
      bucketName,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      bucketName: role === 'private' ? 'bhargav-private' : 'bhargav-public',
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'R2 check failed',
    };
  }
}
