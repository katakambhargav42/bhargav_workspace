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
    await expect(page.getByRole('heading', { name: 'Code Studio', exact: true })).toBeVisible();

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
});
