# Troubleshooting

## 1. Redirected back to `/login?error=AccessDenied`
- Ensure `ADMIN_EMAIL` matches the exact Google account email you signed in with.
- Ensure your Google account email is verified (`email_verified: true`).
- If `ADMIN_GOOGLE_SUB` is set, confirm it matches your Google account's immutable `sub` ID.

## 2. `/login` shows `Authentication Setup Required`
- Verify `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, and `ADMIN_EMAIL` are set in `.env.local` (or Vercel Production Environment Variables).

## 3. Browser Upload Fails with Network / CORS Error
- Confirm `bhargav-private` CORS policy includes your exact origin (`http://localhost:3000` or `https://<your-app>.vercel.app`), `PUT` method, and `Content-Type` / `Content-Length` headers.
- Verify system clock is accurate (S3 presigned URLs fail if client/server clocks drift significantly).

## 4. Monaco Code Studio Blank or Blocked by CSP
- Run `node scripts/copy-monaco.mjs` (or `pnpm install`) so `public/monaco/vs` exists.
- Confirm you did not modify `next.config.ts` `worker-src 'self' blob:` directive.

## 5. `403 RECENT_AUTH_REQUIRED` on Sensitive Action
- High-sensitivity actions (permanent deletion, session revocation, publishing, PR merge, settings save) require authentication within `RECENT_AUTH_MAX_AGE_SECONDS` (default 1 hour). Sign out and sign back in with Google to refresh `authTime`.

## 6. Database Error in Production
- Local SQLite (`ALLOW_LOCAL_SQLITE=true`) is disabled in production deployments. Ensure `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_D1_API_TOKEN` are set and `pnpm db:migrate` has been run.
