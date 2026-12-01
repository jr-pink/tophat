import { expect } from '@playwright/test';

/** The sidebar has drawn its first rows. A failure names any client exception the page threw. */
export async function waitForBoot(page, timeout = 15_000) {
  try {
    await page.waitForSelector('[data-testid="chat-list"]', { timeout });
    await expect(page.getByTestId('chat-row').first()).toBeVisible({ timeout });
  } catch (error) {
    const said = [...new Set((page.pageErrors || []).filter(Boolean))];
    throw new Error(`boot did not complete in ${timeout}ms; ${said.length ? `the page threw: ${said.slice(0, 4).join(' | ')}` : 'the page reported no client exception'}\n${error.message}`);
  }
}
