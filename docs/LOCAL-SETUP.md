# Local Setup Guide

## Prerequisites

- **Node.js**: `>= 22.0.0` (verified on Node `v24.21.0`)
- **pnpm**: `>= 10.0.0` (verified on pnpm `12.14.0`)
- **Git**

## 1. Install Dependencies

```bash
pnpm install
```

This also runs `scripts/copy-monaco.mjs` automatically via `postinstall` to populate `public/monaco/vs`.

## 2. Configure Environment Variables

```bash
cp .env.example .env.local
```

Minimum required values in `.env.local` to run locally with Google sign-in and local SQLite:

```env
APP_URL=http://localhost:3000
NEXTAUTH_URL=http://localhost:3000
AUTH_SECRET=<output of `openssl rand -base64 32`>
NEXTAUTH_SECRET=<same as AUTH_SECRET>
AUTH_GOOGLE_ID=<your-google-oauth-client-id>
AUTH_GOOGLE_SECRET=<your-google-oauth-client-secret>
ADMIN_EMAIL=<your-google-email@gmail.com>
ALLOW_LOCAL_SQLITE=true
LOCAL_SQLITE_PATH=./data/workspace.db
```

Add `R2_*`, `CLOUDFLARE_D1_*`, `GITHUB_APP_*`, and `VERCEL_*` variables as you connect each integration.

## 3. Initialize Local Database

```bash
pnpm db:migrate:local
```

## 4. Start Development Server

```bash
pnpm dev
```

Visit [http://localhost:3000](http://localhost:3000). Unauthenticated requests redirect to `/login`.
