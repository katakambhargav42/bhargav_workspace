# Testing Guide

## Test Suites

1. **Unit Tests (`tests/unit/*.test.ts`, `tests/unit/*.test.tsx`)**
   - Allowlist fail-closed checks, verified-email enforcement, Google subject binding, env validation
   - R2 filename sanitization, MIME & magic-byte inspection, object key validation, storage warning tiers
   - GitHub path validation, sensitive secret path blocking, protected branch rules, commit plan validation
   - React Testing Library UI component tests (`LoginCard`, `ConfirmActionDialog`)
2. **Integration Tests (`tests/integration/*.test.ts`)**
   - Uses real `node:sqlite` (`DatabaseSync`) with `migrations/0001_initial_schema.sql` and a mocked R2 network boundary
   - Folder CRUD & cycle prevention, upload initiation/idempotency/finalization, invalid signature rejection, abort cleanup, trash/restore/permanent delete
   - Resume publishing & unpublishing revocation
   - Portfolio CMS approval allowlisting & version rollback
   - Unauthorized API `401` enforcement & audit log token scrubbing
3. **Playwright E2E Tests (`tests/e2e/*.spec.ts`)**
   - Runs across Desktop Chrome and Mobile Pixel 7 viewports against isolated local SQLite (`./data/playwright-e2e.db`) and test-only auth harness (`ENABLE_TEST_AUTH_HARNESS=true`, strictly disabled in production/preview).

## Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```
