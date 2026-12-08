import { isGitHubConfigured, parseEnv } from '@/lib/env';
import { requireApiAuth } from '@/server/auth/session';
import { getDbClient } from '@/server/db/client';
import { listAuthorizedRepositories } from '@/server/github/service';
import { handleApiError, jsonOk } from '@/server/security/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const owner = await requireApiAuth(request);
    const { searchParams } = new URL(request.url);
    const raw = (searchParams.get('q') ?? '').trim().toLowerCase();

    if (!raw || raw.length < 1) {
      return jsonOk({ items: [] });
    }

    const pattern = `%${raw}%`;
    const db = getDbClient();

    const [files, folders, certs, resumes] = await Promise.all([
      db.query<{ id: string; name: string; category: string; folder_id: string | null }>(
        `SELECT id, name, category, folder_id FROM files
         WHERE user_id = ? AND deleted_at IS NULL
           AND (LOWER(name) LIKE ? OR LOWER(COALESCE(description, '')) LIKE ? OR LOWER(category) LIKE ?)
         ORDER BY updated_at DESC LIMIT 8`,
        [owner.userId, pattern, pattern, pattern],
      ),
      db.query<{ id: string; name: string; category: string }>(
        `SELECT id, name, category FROM folders
         WHERE user_id = ? AND deleted_at IS NULL AND LOWER(name) LIKE ?
         ORDER BY updated_at DESC LIMIT 6`,
        [owner.userId, pattern],
      ),
      db.query<{ id: string; title: string; issuing_organization: string }>(
        `SELECT id, title, issuing_organization FROM certificates
         WHERE user_id = ? AND deleted_at IS NULL
           AND (LOWER(title) LIKE ? OR LOWER(issuing_organization) LIKE ?)
         ORDER BY updated_at DESC LIMIT 6`,
        [owner.userId, pattern, pattern],
      ),
      db.query<{ id: string; title: string; variant: string }>(
        `SELECT id, title, variant FROM resumes
         WHERE user_id = ? AND deleted_at IS NULL
           AND (LOWER(title) LIKE ? OR LOWER(variant) LIKE ?)
         ORDER BY updated_at DESC LIMIT 5`,
        [owner.userId, pattern, pattern],
      ),
    ]);

    const items: Array<{
      id: string;
      type: 'file' | 'folder' | 'certificate' | 'resume' | 'repository';
      title: string;
      subtitle: string;
      href: string;
    }> = [
      ...files.map((f) => ({
        id: `file:${f.id}`,
        type: 'file' as const,
        title: f.name,
        subtitle: `Drive · ${f.category}`,
        href: f.folder_id ? `/drive/folders/${f.folder_id}` : '/drive',
      })),
      ...folders.map((f) => ({
        id: `folder:${f.id}`,
        type: 'folder' as const,
        title: f.name,
        subtitle: `Folder · ${f.category}`,
        href: `/drive/folders/${f.id}`,
      })),
      ...certs.map((c) => ({
        id: `cert:${c.id}`,
        type: 'certificate' as const,
        title: c.title,
        subtitle: `Certificate · ${c.issuing_organization}`,
        href: '/certificates',
      })),
      ...resumes.map((r) => ({
        id: `resume:${r.id}`,
        type: 'resume' as const,
        title: r.title,
        subtitle: `Resume · ${r.variant}`,
        href: '/resumes',
      })),
    ];

    if (isGitHubConfigured(parseEnv())) {
      try {
        const repos = await listAuthorizedRepositories(owner.userId);
        for (const repo of repos) {
          if (
            repo.fullName.toLowerCase().includes(raw) ||
            (repo.description ?? '').toLowerCase().includes(raw)
          ) {
            items.push({
              id: `repo:${repo.fullName}`,
              type: 'repository',
              title: repo.fullName,
              subtitle: repo.language ? `GitHub · ${repo.language}` : 'GitHub Repository',
              href: `/github/repositories/${repo.owner}/${repo.name}`,
            });
          }
        }
      } catch {
        // Do not fail search if GitHub API is temporarily unavailable
      }
    }

    return jsonOk({ items: items.slice(0, 20) });
  } catch (err) {
    return handleApiError(err);
  }
}
