# Implementation Status

| Module | Status | Notes |
| --- | --- | --- |
| Auth.js Google OAuth & Fail-Closed Allowlist | Implemented & Unit/E2E Tested | Uses stable `next-auth@4.24.15` with D1 revocation & `session_generation` checks; live Google OAuth requires user credentials |
| Cloudflare D1 Persistence & SQL Migrations | Implemented & Integration Tested | Uses D1 REST API (and optional Worker bridge) in production; parity-tested via `node:sqlite` locally |
| Cloudflare R2 Presigned Upload & Verification | Implemented & Integration Tested | Direct browser PUT to `staging/`, server `HeadObject` + magic bytes + SHA-256 + immutable `vault/` copy; live R2 tested once bucket credentials are supplied |
| Cloud Drive, Documents, Favorites, Recent, Trash | Implemented & E2E Tested | Nested DB folders, grid/list views, search/sort/filter, version replacement, sandboxed previews |
| Certificate Vault | Implemented & E2E Tested | Academic/technical categories, card/list views, deliberate publish confirmation |
| Resume Manager & `/api/public/resume` | Implemented & Integration/E2E Tested | Variant management, version comparison, instant publish/unpublish |
| GitHub App Integration & Repo Manager | Implemented & Safety Unit Tested | Installation auth, repo authorization checks, files, branches, commits, PRs, issues, Actions; live API requires GitHub App credentials |
| Monaco Code Studio | Implemented | Lazy-loaded self-hosted Monaco, multi-file tabs, diff viewer, 7-day local drafts, protected-branch guard, atomic commits |
| Vercel Deployment Center | Implemented | Allowlisted projects, read-only default, scrubbed build events; live API requires Vercel token |
| Portfolio CMS & `/api/public/v1/portfolio` | Implemented & Integration Tested | Draft/published separation, strict public projection, snapshots, rollback |
| Activity Logs, Search, Settings & Security Center | Implemented & Tested | Audit filtering/export, `Ctrl+K` command palette, metadata backup export, session revocation |
