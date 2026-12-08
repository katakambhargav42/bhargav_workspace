# Portfolio Integration Guide

This guide explains how your existing public portfolio (`https://bhargavkatakam.me`, repo `bhargav2006/portfolio`) can later consume published data from Bhargav Workspace **without modifying the portfolio during initial workspace development**.

## 1. Published Endpoints Exposed by Bhargav Workspace

1. **Structured Portfolio Content API (Read-Only, Versioned):**
   `GET https://bhargav-workspace.vercel.app/api/public/v1/portfolio`
   - Returns ONLY entries with `status = 'published'` and `is_approved_for_public = 1`.
   - Applies strict field projection allowlisting; private notes, draft items, audit logs, and credentials are never returned.
   - Cache headers: `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=120`.
   - Rate limited (`120 requests/min/IP`).

2. **Published Resume Endpoint:**
   `GET https://bhargav-workspace.vercel.app/api/public/resume`
   - Issues a `307 Temporary Redirect` to a short-lived (3-minute) signed URL from `bhargav-public` (or returns JSON metadata with `?format=json`).
   - Cache headers: `Cache-Control: no-store, max-age=0` so swapping or unpublishing a resume takes effect immediately without redeploying either app.

## 2. Consuming from Existing Next.js Portfolio (Server-Side)

In your existing Next.js portfolio (Server Components or Route Handlers), fetch cleanly with a fallback to existing static data so `bhargavkatakam.me` stays resilient:

```ts
// Example server-side fetch helper for bhargavkatakam.me (to add later)
export async function fetchWorkspacePortfolio() {
  const baseUrl = process.env.WORKSPACE_PUBLIC_API_URL; // e.g. https://bhargav-workspace.vercel.app
  if (!baseUrl) return null;

  try {
    const res = await fetch(`${baseUrl}/api/public/v1/portfolio`, {
      next: { revalidate: 60 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}
```

For your Resume download link on `bhargavkatakam.me`:

```tsx
<a
  href="https://bhargav-workspace.vercel.app/api/public/resume"
  target="_blank"
  rel="noopener noreferrer"
>
  Download Resume (PDF)
</a>
```

## 3. Preserving Existing Portfolio SEO & Design

- Keep your existing glassmorphism UI, sidebar, canonical URLs, `sitemap.ts`, and AI-readable resources unchanged.
- Use Bhargav Workspace strictly as the headless content & resume source fetched on the server during ISR/SSR, falling back gracefully if unreachable.
