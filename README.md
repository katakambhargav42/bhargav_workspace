# Bhargav Workspace

**Your files. Your code. Your workspace.**

Bhargav Workspace is a private, single-user full-stack personal digital command center built with Next.js App Router, TypeScript, Tailwind CSS, Auth.js (Google OAuth), Cloudflare D1, Cloudflare R2, GitHub App + Octokit, Monaco Editor, and the Vercel REST API.

## Key Capabilities

- **Personal Cloud Drive (`/drive`, `/documents`, `/favorites`, `/recent`, `/trash`)**: Direct browser-to-R2 presigned uploads, magic-byte file verification, SHA-256 checksums, database-managed nested folders, tags, version history, favorites, trash/restore, and sandboxed previews.
- **Certificate Vault (`/certificates`)**: Private vault for academic marksheets, B.Tech/diploma records, technical certifications, and internship letters with explicit manual publish confirmation.
- **Resume Manager (`/resumes`)**: Manage role-specific resume variants, version history, metadata comparison, and instant zero-redeploy publishing to `/api/public/resume`.
- **GitHub Repository Manager (`/github`)**: Private GitHub App installation integration for authorized repositories, file explorer, branches, commit diffs, pull requests, issues, and read-only GitHub Actions runs.
- **Browser Code Studio (`/editor`)**: Lazy-loaded, self-hosted Monaco Editor with multi-file tabs, diff viewer, 7-day local session drafts, protected-branch enforcement, and atomic multi-file commits.
- **Deployment Center (`/deployments`)**: Read-only (by default) Vercel project deployment monitor with scrubbed build events and explicit project allowlisting.
- **Portfolio CMS (`/portfolio`)**: Draft/published portfolio editor with approval toggles, version snapshots, rollback, and public read-only delivery at `/api/public/v1/portfolio`.
- **Security & Activity Center (`/activity`, `/settings`, `/settings/integrations`, `/settings/security`)**: Immutable audit log, session generation revocation, storage quota tracking, live connection diagnostics, and safe metadata backup exports.

## Quick Local Start

```bash
pnpm install
cp .env.example .env.local
# Edit .env.local with AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, ADMIN_EMAIL
pnpm db:migrate:local
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

## Documentation Index

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Local Setup Guide](docs/LOCAL-SETUP.md)
- [Google OAuth Setup](docs/GOOGLE-OAUTH-SETUP.md)
- [Cloudflare R2 Setup & CORS](docs/CLOUDFLARE-R2-SETUP.md)
- [Cloudflare D1 Setup](docs/CLOUDFLARE-D1-SETUP.md)
- [GitHub App Setup](docs/GITHUB-APP-SETUP.md)
- [Vercel Deployment Guide](docs/VERCEL-DEPLOYMENT.md)
- [Portfolio Integration Guide](docs/PORTFOLIO-INTEGRATION.md)
- [Security Model & Hardening](docs/SECURITY.md)
- [Backup & Recovery](docs/BACKUP-RECOVERY.md)
- [Cost Management & Free-Tier Limits](docs/COST-MANAGEMENT.md)
- [Testing Guide](docs/TESTING.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Implementation Status](docs/IMPLEMENTATION-STATUS.md)
