import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const screenshotDir = path.join(process.cwd(), 'test-results', 'visual-audit');

test.describe('Bhargav Workspace E2E', () => {
  test('blocks unauthorized access to protected pages and APIs', async ({ page, request }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('Bhargav Workspace')).toBeVisible();

    const apiRes = await request.get('/api/drive/items');
    expect(apiRes.status()).toBe(401);

    const publicResumeRes = await request.get('/api/public/resume');
    expect([404, 200]).toContain(publicResumeRes.status());
  });

  test('authenticates via isolated test harness and exercises core workspace flows', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    fs.mkdirSync(screenshotDir, { recursive: true });
    const isMobileOrTablet = !testInfo.project.name.includes('desktop');

    await page.goto('/login');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('button', { name: /Sign in with Google/i })).toBeVisible();
    await page.screenshot({
      path: path.join(screenshotDir, `${testInfo.project.name}-login.png`),
      fullPage: true,
    });

    // Sign in using the isolated test-only owner harness (disabled in production/preview)
    await page.getByLabel(/Test Harness Sign-In/i).fill('bhargav.test@example.com');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/dashboard', { timeout: 20_000 });

    await expect(page.getByRole('heading', { name: 'Command Center' })).toBeVisible();
    await expect(page.getByText('Tracked Storage Quota')).toBeVisible();
    await page.screenshot({
      path: path.join(screenshotDir, `${testInfo.project.name}-dashboard.png`),
      fullPage: true,
    });

    // Theme switching
    await page.getByRole('button', { name: 'Switch color theme' }).click();
    await page.getByRole('menuitem', { name: /Dark/i }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Command palette (Ctrl+K)
    await page.keyboard.press('Control+k');
    await expect(page.getByLabel('Global workspace search')).toBeVisible();
    await page.keyboard.press('Escape');

    const navigateViaSidebar = async (linkName: string, expectedUrl: RegExp) => {
      if (isMobileOrTablet) {
        await page.getByRole('button', { name: 'Open navigation menu' }).click();
      }
      await page.getByRole('link', { name: linkName, exact: true }).click();
      await page.waitForURL(expectedUrl);
    };

    // Cloud Drive + Folder Creation
    await navigateViaSidebar('Cloud Drive', /\/drive/);
    await expect(page.getByRole('heading', { name: 'Cloud Drive' })).toBeVisible();
    await page.getByRole('button', { name: 'New Folder' }).click();
    const folderName = `E2E Folder ${Date.now()}`;
    await page.getByLabel('Folder Name').fill(folderName);
    await page.getByRole('button', { name: 'Create Folder' }).click();
    await expect(page.getByText(folderName)).toBeVisible();

    // Certificate Vault + deliberate publish confirmation dialog
    await navigateViaSidebar('Certificates', /\/certificates/);
    await page.getByRole('button', { name: 'Add Certificate' }).click();
    const certTitle = `Playwright Cert ${Date.now()}`;
    await page.getByLabel('Certificate Title').fill(certTitle);
    await page.getByLabel('Issuing Organization').fill('Cloud Native Computing Foundation');
    await page.getByLabel('Issue Date').fill('2026-06-01');
    await page.getByRole('button', { name: 'Save Certificate' }).click();
    await expect(page.getByText(certTitle)).toBeVisible();

    await page.getByRole('button', { name: 'Publish' }).first().click();
    await expect(page.getByText('Approve certificate for publication?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Resume Manager
    await navigateViaSidebar('Resumes', /\/resumes/);
    await page.getByRole('button', { name: 'New Resume Variant' }).click();
    const resumeTitle = `E2E Full Stack ${Date.now()}`;
    await page.getByLabel('Resume Title').fill(resumeTitle);
    await page.getByRole('button', { name: 'Create Variant' }).click();
    await expect(page.getByText(resumeTitle)).toBeVisible();

    // GitHub, Code Studio, Deployments, Portfolio CMS, Activity
    await navigateViaSidebar('GitHub', /\/github/);
    await expect(page.getByRole('heading', { name: 'GitHub Repositories' })).toBeVisible();

    await navigateViaSidebar('Code Studio', /\/editor/);
    await expect(
      page
        .getByRole('heading', { name: 'Code Studio', exact: true })
        .or(page.getByRole('button', { name: 'Review & Commit' })),
    ).toBeVisible();

    await navigateViaSidebar('Deployments', /\/deployments/);
    await expect(
      page.getByRole('heading', { name: 'Deployment Center', exact: true }),
    ).toBeVisible();

    await navigateViaSidebar('Portfolio CMS', /\/portfolio/);
    await expect(page.getByRole('heading', { name: 'Portfolio CMS', exact: true })).toBeVisible();

    await navigateViaSidebar('Activity & Security', /\/activity/);
    await expect(
      page.getByRole('heading', { name: /Activity & Security Audit Log/i }),
    ).toBeVisible();

    // Settings, Integrations & Security Center
    await navigateViaSidebar('Settings', /\/settings$/);
    await expect(
      page.getByRole('heading', { name: 'Workspace Settings', exact: true }),
    ).toBeVisible();

    await navigateViaSidebar('Integrations', /\/settings\/integrations/);
    await expect(page.getByText('Google OAuth & Owner Allowlist')).toBeVisible();

    await navigateViaSidebar('Security Center', /\/settings\/security/);
    await page.getByRole('button', { name: 'Revoke All Active Sessions' }).click();
    await expect(page.getByText('Revoke all active sessions?')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Verify zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });

  test('manages GitHub files, uploads, duplicates, folder operations, and previews via explorer UI', async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    fs.mkdirSync(screenshotDir, { recursive: true });

    await page.goto('/login');
    await page.waitForLoadState('networkidle');
    await page.getByLabel(/Test Harness Sign-In/i).fill('bhargav.test@example.com');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/dashboard', { timeout: 20_000 });

    // Stateful fixture store simulating GitHub repository APIs without modifying real repos
    const branches = [
      { name: 'main', sha: 'sha-main-001', protected: true },
      { name: 'feat/uploads', sha: 'sha-feat-001', protected: false },
    ];
    const repoFiles: Array<{ path: string; sha: string; size: number; content: string; kind?: string }> = [
      { path: 'README.md', sha: 'sha-readme', size: 32, content: '# Sample Workspace Repo\n' },
      { path: 'docs/resume.pdf', sha: 'sha-pdf', size: 24, content: '%PDF-1.4\n%test\n', kind: 'pdf' },
    ];
    let commitSeq = 1;

    await page.route('**/api/github/repos/bhargav2006/sample-repo**', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const pathname = url.pathname;

      if (pathname.endsWith('/sample-repo')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            repo: {
              fullName: 'bhargav2006/sample-repo',
              description: 'Mocked E2E repository fixture',
              private: false,
              defaultBranch: 'main',
              htmlUrl: 'https://github.com/bhargav2006/sample-repo',
              language: 'TypeScript',
            },
            branches,
            readmeHtml: '<h1>Sample Workspace Repo</h1>',
          }),
        });
      }

      if (pathname.endsWith('/branches') && req.method() === 'POST') {
        const body = req.postDataJSON() as { newBranch: string };
        branches.push({ name: body.newBranch, sha: 'sha-new-branch', protected: false });
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }

      if (pathname.endsWith('/tree')) {
        const dirs = Array.from(
          new Set(
            repoFiles
              .map((f) => (f.path.includes('/') ? f.path.split('/').slice(0, -1).join('/') : ''))
              .filter(Boolean),
          ),
        );
        const branchName = url.searchParams.get('branch') || 'main';
        const branchObj = branches.find((b) => b.name === branchName) ?? branches[0]!;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            branchSha: branchObj.sha,
            dirs,
            files: repoFiles.map((f) => ({ path: f.path, sha: f.sha, size: f.size })),
            truncated: false,
          }),
        });
      }

      if (pathname.endsWith('/contents')) {
        const targetPath = url.searchParams.get('path') || '';
        const ref = url.searchParams.get('ref') || 'main';
        const exact = repoFiles.find((f) => f.path === targetPath);
        if (exact) {
          if (exact.path.endsWith('.pdf')) {
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                kind: 'pdf',
                path: exact.path,
                name: exact.path.split('/').pop(),
                size: exact.size,
                sha: exact.sha,
                ref,
                htmlUrl: `https://github.com/bhargav2006/sample-repo/blob/${ref}/${exact.path}`,
              }),
            });
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              kind: 'file',
              path: exact.path,
              name: exact.path.split('/').pop(),
              size: exact.size,
              sha: exact.sha,
              content: exact.content,
            }),
          });
        }

        const prefix = targetPath ? `${targetPath}/` : '';
        const seenDirs = new Set<string>();
        const entries: Array<{ name: string; path: string; type: string; size: number }> = [];
        for (const f of repoFiles) {
          if (!f.path.startsWith(prefix)) continue;
          const rest = f.path.slice(prefix.length);
          if (rest.includes('/')) {
            const dirName = rest.split('/')[0]!;
            const dirPath = `${prefix}${dirName}`;
            if (!seenDirs.has(dirPath)) {
              seenDirs.add(dirPath);
              entries.push({ name: dirName, path: dirPath, type: 'dir', size: 0 });
            }
          } else {
            entries.push({ name: rest, path: f.path, type: 'file', size: f.size });
          }
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ kind: 'directory', path: targetPath, entries }),
        });
      }

      if (pathname.endsWith('/raw')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/pdf',
          body: Buffer.from('%PDF-1.4\n%mock pdf\n'),
        });
      }

      if (pathname.endsWith('/upload') && req.method() === 'POST') {
        const sha = `commit-upload-${commitSeq++}`;
        repoFiles.push({
          path: 'notes.txt',
          sha: `sha-${sha}`,
          size: 18,
          content: 'Uploaded text note',
        });
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            commit: {
              sha,
              message: 'Upload notes and binary assets',
              htmlUrl: `https://github.com/bhargav2006/sample-repo/commit/${sha}`,
              filesCommitted: [
                {
                  path: 'notes.txt',
                  changeType: 'added',
                  checksumSha256: 'deadbeef12345678',
                  sizeBytes: 18,
                },
              ],
              skippedPaths: [],
            },
          }),
        });
      }

      if (pathname.endsWith('/commits') && req.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            commits: [
              {
                sha: 'abcdef123456',
                message: 'Initial commit',
                authorName: 'Katakam Bhargav',
                date: '2026-12-01T10:00:00Z',
                htmlUrl: 'https://github.com/bhargav2006/sample-repo/commit/abcdef123456',
              },
            ],
          }),
        });
      }

      if (pathname.endsWith('/commits') && req.method() === 'POST') {
        const body = req.postDataJSON() as {
          message: string;
          changes: Array<{ path: string; action: string; content?: string }>;
        };
        for (const ch of body.changes) {
          if (ch.action === 'upsert') {
            repoFiles.push({
              path: ch.path,
              sha: `sha-${commitSeq}`,
              size: (ch.content ?? '').length,
              content: ch.content ?? '',
            });
          } else if (ch.action === 'delete_folder') {
            for (let i = repoFiles.length - 1; i >= 0; i--) {
              if (repoFiles[i]!.path.startsWith(`${ch.path}/`)) {
                repoFiles.splice(i, 1);
              }
            }
          }
        }
        const sha = `commit-ops-${commitSeq++}`;
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            commit: {
              sha,
              message: body.message,
              htmlUrl: `https://github.com/bhargav2006/sample-repo/commit/${sha}`,
              filesCommitted: body.changes.length,
            },
          }),
        });
      }

      return route.continue();
    });

    await page.goto('/github/repositories/bhargav2006/sample-repo');
    await expect(page.getByRole('heading', { name: 'bhargav2006/sample-repo' })).toBeVisible();

    // Public repo & protected branch warnings visible on main
    await expect(page.getByText(/Public repository:/i)).toBeVisible();
    await expect(page.getByText(/Branch main is protected/i)).toBeVisible();

    // Switch to unprotected feature branch for committing
    await page.getByRole('combobox', { name: 'Select branch' }).click();
    await page.getByRole('option', { name: 'feat/uploads' }).click();
    await expect(page.getByText(/Branch main is protected/i)).not.toBeVisible();

    // Verify Add File dropdown items
    await page.getByRole('button', { name: 'Add File' }).click();
    await expect(page.getByRole('menuitem', { name: 'Create new file' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Upload files' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Upload folder' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Create folder' })).toBeVisible();

    // Upload files from device (text + binary PDF)
    await page.getByRole('menuitem', { name: 'Upload files' }).click();
    await expect(page.getByText(/Upload Limits \(Vercel Safe\)/i)).toBeVisible();
    await page.locator('input[aria-label="Choose files from device"]').setInputFiles([
      {
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Uploaded text note'),
      },
      {
        name: 'diagram.png',
        mimeType: 'image/png',
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      },
    ]);
    await expect(page.getByText('notes.txt')).toBeVisible();
    await expect(page.getByText('diagram.png')).toBeVisible();
    await page.getByLabel('Commit message').fill('Upload text and binary files');
    await page.getByRole('button', { name: 'Commit & Push' }).click();
    await expect(page.getByText('Commit uploaded files to GitHub?')).toBeVisible();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Commit & Push' }).click();
    await expect(page.getByText('View commit on GitHub')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    // Preview PDF safely in sandboxed iframe and inspect file history
    await page.getByRole('button', { name: 'docs', exact: true }).click();
    await page.getByRole('button', { name: 'Actions for resume.pdf' }).click();
    await page.getByRole('menuitem', { name: 'Preview' }).click();
    await expect(page.locator('iframe[title="PDF Preview: resume.pdf"]')).toBeVisible();
    await page.getByRole('button', { name: 'History' }).click();
    await expect(page.getByText('Initial commit')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'sample-repo', exact: true }).click();

    // Stage folder deletion with explicit affected-file confirmation and push via StagingPanel
    await page.getByRole('button', { name: 'Actions for docs' }).click();
    await page.getByRole('menuitem', { name: 'Delete folder' }).click();
    await expect(page.getByText(/and 1 nested file\(s\)/i)).toBeVisible();
    await page.getByRole('button', { name: 'Stage Deletion' }).click();
    await expect(page.getByText('Staging & Commit')).toBeVisible();
    await page.getByRole('button', { name: 'Commit & Push' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Commit & Push' }).click();
    await expect(page.getByText('Open commit on GitHub')).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, `${testInfo.project.name}-github-repo.png`),
      fullPage: true,
    });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
