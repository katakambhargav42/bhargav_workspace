# Cloudflare D1 Setup

Cloudflare D1 stores all workspace metadata, folders, file versions, certificates, resumes, portfolio content, rate-limit counters, and audit logs.

## 1. Create the D1 Database

1. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) -> **Workers & Pages -> D1 SQL Database**.
2. Click **Create** and name it `bhargav-workspace-db`.
3. Copy the **Database ID** (`CLOUDFLARE_D1_DATABASE_ID`) and your **Account ID** (`CLOUDFLARE_ACCOUNT_ID`).

## 2. Create a Least-Privilege D1 API Token

1. Open **My Profile -> API Tokens -> Create Token -> Custom Token**.
2. Under **Permissions**:
   - `Account` -> `D1` -> `Edit`
3. Restrict **Account Resources** to your own Cloudflare account.
4. Copy the generated token into `CLOUDFLARE_D1_API_TOKEN`.

## 3. Apply Schema Migrations

With `.env.local` (or exported env vars) containing `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_D1_API_TOKEN`:

```bash
pnpm db:migrate
```

Alternatively, using Wrangler CLI:

```bash
npx wrangler d1 execute bhargav-workspace-db --remote --file=./migrations/0001_initial_schema.sql
```

## 4. D1 REST API Rate Limits & Optional Worker Bridge

- Cloudflare's global REST API enforces **1,200 requests per 5 minutes per user/token**. For single-user personal usage this is ample.
- Cloudflare D1 Free Tier includes **5 million rows read/day** and **100,000 rows written/day** (500 MB database cap).
- If you later prefer Worker-bound queries instead of the REST API, deploy `scripts/d1-worker-bridge/worker.ts` with `wrangler deploy` and set `CLOUDFLARE_D1_WORKER_URL` and `CLOUDFLARE_D1_WORKER_TOKEN`.
