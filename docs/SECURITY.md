# Security Model & Hardening

Bhargav Workspace is designed as a high-sensitivity single-user private command center.

## 1. Authentication & Authorization (Fail-Closed)

- **Owner Allowlist (`src/server/auth/allowlist.ts`)**: Fails closed if `ADMIN_EMAIL` or `AUTH_SECRET` is missing. Requires Google `email_verified === true`, exact case-insensitive email match, and matches `ADMIN_GOOGLE_SUB` when configured.
- **Defense in Depth**: `src/proxy.ts` provides outer UX redirection only; every protected Server Component (`requireAuth()`), API Route Handler (`requireApiAuth()`), and sensitive mutation (`assertRecentAuth()`) independently enforces session, allowlist, and D1 revocation checks.
- **Durable Session Revocation**: Every JWT embeds a unique `jti` and `sessionGeneration`. Revoking a single session inserts into `session_revocations`; revoking all sessions increments `users.session_generation` in D1.
- **Google 2-Step Verification**: The owner must enable Google 2-Step Verification on their Google account. The application does not claim to programmatically verify Google's external MFA state.

## 2. CSRF, Origin Validation & Rate Limiting

- State-changing API calls (`POST`, `PATCH`, `PUT`, `DELETE`) verify `Origin` / `Referer` against the configured `APP_URL` / `NEXTAUTH_URL` origin (`src/server/security/origin.ts`).
- Persistent rate limiting (`rate_limit_records` in D1) protects upload initiation and public endpoints.

## 3. File Upload & Content Security

- Presigned `PUT` URLs target isolated `staging/{userId}/{uploadId}/...` keys only.
- Post-upload server verification checks `HeadObject` size, inspects magic bytes (`%PDF-`, PNG, JPEG, WEBP, ZIP/OOXML, UTF-8 without NUL/HTML/SVG smuggling), computes streaming `SHA-256`, and copies to an immutable `vault/...` key.
- Blocked extensions: `.exe`, `.bat`, `.sh`, `.html`, `.htm`, `.svg`, `.js`, `.ps1`, `.msi`, etc.
- Note: Magic-byte inspection validates file headers and rejects obvious HTML/active smuggling, **not** full antivirus/malware scanning. Keep OS endpoint protection active and store high-risk archives locally encrypted if needed.
- Note on R2 size enforcement: Signed `PutObject` requests bind `ContentLength`, while post-upload verification handles recovery if a client bypasses constraints.

## 4. CSP & HTTP Security Headers (`next.config.ts`)

- Self-hosted Monaco assets (`/monaco/vs`) eliminate third-party JS CDN dependencies.
- Private routes send `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Robots-Tag: noindex, nofollow, noarchive, nosnippet`, and `Cache-Control: no-store, private, max-age=0`.

## 5. GitHub & Vercel Guardrails

- GitHub App requests minimal repository-level permissions (`Metadata: Read`, `Contents: Read/Write`, `PRs: Read/Write`, `Issues: Read/Write`, `Actions: Read`).
- Direct commits to `main`, `master`, `production`, `prod`, and GitHub-protected branches are blocked. Force push is never supported.
- Committing `.env*`, `*.pem`, `*.key`, `*.p12`, and `.github/workflows/*` from Code Studio is blocked.
- All commits verify `expectedBaseSha` before updating branch refs (`409 COMMIT_CONFLICT` on divergence).
