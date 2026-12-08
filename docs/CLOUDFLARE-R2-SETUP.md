# Cloudflare R2 Setup & CORS

Bhargav Workspace uses two private Cloudflare R2 Standard buckets:

1. `bhargav-private` — Personal documents, certificates, resume drafts, file versions, and temporary `staging/` uploads.
2. `bhargav-public` — Explicitly approved published resume and portfolio assets (served only via short-lived signed URLs from Next.js API endpoints).

**Important:** Keep **Public Development URL (`r2.dev`)** and **Custom Domains** disabled on **both** buckets.

## 1. Create the Buckets

1. In [Cloudflare Dashboard](https://dash.cloudflare.com/), go to **R2 Object Storage -> Create bucket**.
2. Create `bhargav-private` (Location: Automatic, Storage Class: **Standard**).
3. Create `bhargav-public` (Location: Automatic, Storage Class: **Standard**).

## 2. Configure Bucket CORS (`bhargav-private`)

Direct browser uploads use presigned `PUT` URLs. Configure CORS on `bhargav-private` under **Bucket -> Settings -> CORS Policy**:

```json
[
  {
    "AllowedOrigins": [
      "http://localhost:3000",
      "https://bhargav-workspace.vercel.app"
    ],
    "AllowedMethods": [
      "GET",
      "PUT",
      "HEAD"
    ],
    "AllowedHeaders": [
      "Content-Type",
      "Content-Length"
    ],
    "ExposeHeaders": [
      "ETag"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

Never use `"*"` for `AllowedOrigins` on `bhargav-private`. Update the production origin if your assigned Vercel URL differs.

## 3. Configure Staging Lifecycle Rule (`bhargav-private`)

Add an Object Lifecycle Rule on `bhargav-private` to automatically expire abandoned uploads:

- **Prefix:** `staging/`
- **Action:** Delete object after **1 day**

## 4. Generate Bucket-Scoped R2 API Tokens

1. Go to **R2 Object Storage -> Manage R2 API Tokens -> Create API token**.
2. Create one token scoped to **Object Read & Write** on `bhargav-private` only (`R2_PRIVATE_ACCESS_KEY_ID` / `R2_PRIVATE_SECRET_ACCESS_KEY`).
3. Create a second token scoped to **Object Read & Write** on `bhargav-public` only (`R2_PUBLIC_ACCESS_KEY_ID` / `R2_PUBLIC_SECRET_ACCESS_KEY`).
4. Copy your Cloudflare Account ID into `R2_ACCOUNT_ID`.
