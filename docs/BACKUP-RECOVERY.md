# Backup & Recovery Guide

**Important:** Keeping a second bucket (`bhargav-public`) inside the same Cloudflare account is **not** an independent backup. Maintain offline/local backups of critical personal records.

## 1. Metadata Backup (From Security Center)

1. Open `/settings/security` -> **Download Metadata Backup JSON**.
2. Save `bhargav-workspace-metadata-backup.json` safely. It includes folders, file records, SHA-256 checksums, certificates, resumes, and portfolio content — and **never** includes credentials, tokens, or signed URLs.

## 2. Full Private R2 Object Backup (Local Script)

Large file archives must not be assembled in Vercel Functions. Run the local backup script with your `R2_PRIVATE_*` credentials in `.env.local`:

```bash
pnpm backup:export
```

This streams every non-staging object from `bhargav-private` into `./backups/<timestamp>/objects/` and generates `./backups/<timestamp>/manifest.json` with SHA-256 checksums.

## 3. Encrypted Offline Storage for High-Sensitivity Records

For government IDs, academic marksheets, and tax/identity records:

1. Archive the downloaded backup folder with strong encryption (for example, `7z a -p -mhe=on vault-backup.7z backups/<timestamp>` or `age` / VeraCrypt).
2. Store the encrypted archive on an offline drive or separate encrypted cloud provider.

## 4. D1 Database Export & Recovery

```bash
npx wrangler d1 export bhargav-workspace-db --remote --output=./backups/d1-export.sql
```

To reconcile R2 objects against D1 metadata after any incident:

```bash
pnpm reconcile
```
