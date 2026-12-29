import { test, expect } from '@playwright/test';

test.describe('Dual-Session Interview Smoke Flow', () => {
  test('recruiter demo + candidate invite join + real-time sync + end & report', async ({ browser, baseURL }) => {
    const recruiterContext = await browser.newContext();
    const candidateContext = await browser.newContext();

    const recruiterPage = await recruiterContext.newPage();
    const candidatePage = await candidateContext.newPage();

    try {
      // 1. Recruiter opens /login and starts Live Demo
      await recruiterPage.goto('/login', { waitUntil: 'domcontentloaded' });
      const demoButton = recruiterPage.getByRole('button', { name: /try live demo/i });
      await expect(demoButton).toBeVisible();
      await demoButton.click();

      // Verify recruiter lands in interview workspace with INTERVIEWER role
      await recruiterPage.waitForURL(/\/interviews\/[^/?#]+/);
      await expect(recruiterPage.getByText('Role: INTERVIEWER')).toBeVisible();

      const interviewUrl = new URL(recruiterPage.url());
      const interviewId = interviewUrl.pathname.split('/interviews/')[1].split('/')[0];
      const invitePath = `/interviews/${interviewId}?demoInvite=1`;

      // 2. Candidate opens ?demoInvite=1 in a completely isolated browser context
      await candidatePage.goto(invitePath, { waitUntil: 'domcontentloaded' });
      await expect(candidatePage.getByText('Role: CANDIDATE')).toBeVisible();
      await expect(candidatePage.getByText('Connected')).toBeVisible();

      // 3. Verify real-time state sync: interviewer starts interview (if scheduled) and toggles lock
      const startBtn = recruiterPage.getByRole('button', { name: 'Start Interview' });
      if (await startBtn.isVisible().catch(() => false)) {
        await startBtn.click();
        await expect(recruiterPage.getByText('IN_PROGRESS')).toBeVisible();
        await expect(candidatePage.getByText('IN_PROGRESS')).toBeVisible();
      }

      const lockBtn = recruiterPage.getByRole('button', { name: 'Lock Editor' });
      if (await lockBtn.isVisible().catch(() => false)) {
        await lockBtn.click();
        await expect(recruiterPage.getByRole('button', { name: 'Unlock Editor' })).toBeVisible();
        await recruiterPage.getByRole('button', { name: 'Unlock Editor' }).click();
        await expect(recruiterPage.getByRole('button', { name: 'Lock Editor' })).toBeVisible();
      }

      // 4. Recruiter ends the interview and verifies Executive Report renders cleanly
      const endBtn = recruiterPage.getByRole('button', { name: 'End Interview' });
      if (await endBtn.isVisible().catch(() => false)) {
        await endBtn.click();
      }
      await expect(recruiterPage.getByText('COMPLETED')).toBeVisible();

      const viewReportBtn = recruiterPage.getByRole('button', { name: 'View Report' }).first();
      await expect(viewReportBtn).toBeVisible();
      await viewReportBtn.click();

      await recruiterPage.waitForURL(new RegExp(`/interviews/${interviewId}/report`));
      await expect(recruiterPage.getByText('Structured Evaluation Scorecard')).toBeVisible();
      await expect(recruiterPage.getByRole('button', { name: /export pdf/i })).toBeVisible();

      // Ensure candidate cannot spoof report URL directly
      await candidatePage.goto(`${baseURL}/interviews/${interviewId}/report`, { waitUntil: 'domcontentloaded' });
      await expect(candidatePage.getByText(/Interviewer Access Only|Unable to Load Executive Report/i)).toBeVisible();
    } finally {
      await candidateContext.close();
      await recruiterContext.close();
    }
  });
});
