# Architecture Overview

Bhargav Workspace is structured as a **modular monolith** running on Next.js App Router (`Node.js` runtime on Vercel).

## High-Level Topology

```
Browser (React 19 + Monaco + TanStack Query)
   │
   ├── Authenticated JSON/RSC requests ──▶ Next.js App Router (Vercel Node.js)
   │                                          ├── Auth.js v4 (Google OAuth + D1 revocation)
   │                                          ├── Cloudflare D1 (Metadata, Quota, Audit Logs)
   │                                          ├── GitHub App (Octokit Installation Tokens)
   │                                          └── Vercel REST API (Allowlisted Projects)
   │
   └── Direct binary file transfers ─────▶ Cloudflare R2 Standard (Presigned URLs)
                                              ├── bhargav-private (vault & staging)
                                              └── bhargav-public (approved publications)
```

## Directory Structure

- `src/app/` — App Router pages, protected `(workspace)` layout, and Route Handlers (`/api/...`).
- `src/components/` — Brand mark, layout shell, command palette, shared dialogs, and Radix/Tailwind UI primitives.
- `src/features/` — Interactive feature modules (Drive, Certificates, Resumes, GitHub, Code Studio, Deployments, Portfolio CMS, Activity, Settings).
- `src/lib/` — Shared constants, formatting utilities, and Zod environment validation (`env.ts`).
- `src/server/` — Server-only modules (`auth/`, `db/`, `r2/`, `drive/`, `certificates/`, `resumes/`, `github/`, `vercel/`, `portfolio/`, `storage/`, `security/`, `dashboard/`, `settings/`).
- `migrations/` — Versioned SQLite/D1 schema migrations.
- `scripts/` — Migration runner (`migrate.mjs`), local R2 backup (`backup-r2.mjs`), reconciliation (`reconcile-storage.mjs`), Monaco asset copier (`copy-monaco.mjs`), and optional D1 Worker bridge (`d1-worker-bridge/`).
- `tests/` — Unit, integration, and Playwright browser tests.

## Key Architectural Decisions

1. **Auth.js (`next-auth@4.24.15`) over v5 beta**: Selected the maintained stable `4.24.15` release (explicitly compatible with Next.js 16 and React 19) rather than `5.0.0-beta.32`, paired with D1-backed `session_revocations` and `session_generation` checks on every protected request.
2. **Direct-to-R2 Uploads**: File bytes never pass through Vercel Functions. Uploads land in `staging/{userId}/{uploadId}/...`, are verified server-side via `HeadObject` + magic bytes + streaming `SHA-256`, then copied to immutable `vault/{userId}/{fileId}/v{n}/...` keys.
3. **Database-Managed Folders**: Moving or renaming folders updates `folders.parent_id` in D1 without renaming physical R2 object keys.
4. **Self-Hosted Monaco Assets**: `scripts/copy-monaco.mjs` copies `monaco-editor/min/vs` to `public/monaco/vs` so the Content Security Policy requires zero third-party script CDNs.
5. **Dual Database Driver**: Production uses Cloudflare D1 via the official REST API (or optional Worker bridge); local development and tests use Node 24's built-in `node:sqlite` (`DatabaseSync`) against the exact same SQL migrations.
