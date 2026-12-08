# Vercel Deployment Guide

## 1. Prerequisites

- GitHub repository containing `bhargav-workspace` (recommended: **private repository**)
- Cloudflare D1 database migrated via `pnpm db:migrate`
- Cloudflare R2 buckets (`bhargav-private` and `bhargav-public`) created with explicit CORS
- Google OAuth Web Client configured

## 2. Import Project in Vercel (Hobby Plan Compatible)

1. Open [Vercel Dashboard](https://vercel.com/new) and import `bhargav2006/bhargav-workspace` (private repo).
2. Preferred project name: `bhargav-workspace` (`https://bhargav-workspace.vercel.app`, subject to availability).
3. Build settings (auto-detected):
   - **Framework Preset:** Next.js
   - **Install Command:** `pnpm install --frozen-lockfile`
   - **Build Command:** `pnpm build` (runs `scripts/copy-monaco.mjs && next build`)
   - **Node.js Version:** `22.x` or `24.x`

## 3. Configure Environment Variables (Production Scope Only)

Add all required variables from `.env.example` under **Project Settings -> Environment Variables**.

- Restrict sensitive production credentials (`AUTH_SECRET`, `R2_*`, `CLOUDFLARE_D1_API_TOKEN`, `GITHUB_APP_PRIVATE_KEY_BASE64`, `VERCEL_API_TOKEN`) to the **Production** environment rather than untrusted Preview deployments.
- Ensure `ALLOW_LOCAL_SQLITE` is **not** set to `true` in production; D1 REST API variables are mandatory.
- Set `APP_URL` and `NEXTAUTH_URL` to your assigned Vercel domain (e.g. `https://bhargav-workspace.vercel.app`).

## 4. Vercel API Token for Deployment Center

1. In Vercel **Account Settings -> Tokens**, create a scoped token (`VERCEL_API_TOKEN`).
2. Copy the Project ID(s) (`prj_...`) from **Project Settings -> General** into `VERCEL_ALLOWED_PROJECT_IDS` (comma-separated).
3. Keep `VERCEL_ALLOW_REDEPLOY=false` unless you explicitly want redeploy triggers enabled in the UI.

## 5. Post-Deployment Updates

If Vercel assigns a URL different from `https://bhargav-workspace.vercel.app`:

1. Update Google OAuth Authorized Origins & Callback URI (`https://<assigned-domain>/api/auth/callback/google`).
2. Update `bhargav-private` R2 CORS `AllowedOrigins`.
3. Update `APP_URL` and `NEXTAUTH_URL` in Vercel and redeploy.
