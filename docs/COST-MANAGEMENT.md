# Cost Management & Free-Tier Allowances

Bhargav Workspace is architected to operate at **$0/month** within standard provider free-tier limits for personal single-user usage (without relying on paid subscriptions or Student Pack perks).

## 1. Provider Free-Tier Allowances (Verify Current Terms)

- **Vercel Hobby**: Non-commercial personal projects; serverless function execution and bandwidth within Hobby limits. Direct browser-to-R2 uploads avoid routing file payloads through Vercel Functions.
- **Cloudflare R2 Standard**: Free tier typically includes **10 GB/month storage**, **1 million Class A operations**, and **10 million Class B operations** with zero egress fees.
- **Cloudflare D1**: Workers Free Plan includes **500 MB per database**, **5 million rows read/day**, and **100,000 rows written/day**.
- **GitHub App & Google OAuth**: Free for personal repositories and single-user OAuth login.

## 2. Application Controls

- **Tracked Quota**: Default `STORAGE_QUOTA_BYTES` is **8 GiB** across `bhargav-private` + `bhargav-public` (leaving a 2 GB safety buffer below R2's 10 GB allowance).
- **Warnings**: Dashboard & Drive alert at **70%**, **85%**, and **95%**, and block new uploads at **100%**.
- **Per-File Cap**: Default `MAX_UPLOAD_BYTES` is **50 MiB**.
- **Staging Lifecycle**: 1-day auto-expiry on `staging/` prefix plus manual cleanup in `/settings/security`.
- **Bounded Queries**: Pagination on Drive, Audit Logs, GitHub commits/PRs, and active-screen-only Vercel refresh (`60s`).

## 3. Important Billing Disclaimer

The application-tracked quota accounts for files, previous versions, trashed objects, pending upload reservations, and active publications recorded in D1. **It is not a guaranteed Cloudflare billing cap.** Objects uploaded outside the workspace, high API operation counts, or provider pricing changes can still incur charges. Monitor usage directly in the Cloudflare Dashboard, Vercel Dashboard, and Google Cloud Console.
