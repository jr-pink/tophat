import { expect, test } from './fixtures.js';
import { waitForBoot } from './helpers.js';

async function positionOf(page, needle) {
  const rows = await page.getByTestId('chat-row').allTextContents();
  return rows.findIndex((row) => row.includes(needle));
}

async function orderOfIds(page) {
  return page.getByTestId('chat-row').evaluateAll((rows) => rows.map((row) => row.dataset.chat));
}

async function expectAbove(page, higher, lower) {
  const [top, bottom] = [await positionOf(page, higher), await positionOf(page, lower)];
  expect(top, `"${higher}" is not in the sidebar`).toBeGreaterThanOrEqual(0);
  expect(bottom, `"${lower}" is not in the sidebar`).toBeGreaterThanOrEqual(0);
  expect(top, `"${higher}" should sit above "${lower}"`).toBeLessThan(bottom);
}

test.describe('the sidebar holds still unless he writes', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?stay');
    await waitForBoot(page);
  });

  // The two tests that SEND a message (the just-sent chat is first, and stays first while it streams) need a fake runner;
  // they are not ported yet (see README, 'Not ported').

  test('the order does not churn while a chat is being read', async ({ page }) => {
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    
    const order = await orderOfIds(page);
    const target = 'seed-long';
    expect(order, 'need the long transcript in the list').toContain(target);

    
    
    
    
    
    await page.evaluate(() => {
      const snap = () => [...document.querySelectorAll('[data-testid="chat-row"]')]
        .map((row) => row.dataset.chat).filter((id) => id?.startsWith('seed-')).join(',');
      window.__orders = [snap()];
      new MutationObserver(() => {
        const now = snap();
        if (now !== window.__orders[window.__orders.length - 1]) window.__orders.push(now);
      }).observe(document.body, { childList: true, subtree: true });
    });

    await page.locator(`[data-chat="${target}"]`).click();
    await expect(page.getByTestId('transcript')).toContainText('aberration-correction-399', { timeout: 20_000 });
    await page.waitForTimeout(1200);

    const orders = await page.evaluate(() => window.__orders);
    
    
    const moves = orders.slice(1).map((order, index) => {
      const before = orders[index].split(',');
      const after = order.split(',');
      return after
        .map((id, at) => (before.indexOf(id) === at ? null : `${id} ${before.indexOf(id)}->${at}`))
        .filter(Boolean)
        .join(' ');
    });
    expect(orders, `the list re-sorted ${orders.length - 1} time(s) while he read: ${moves.join(' | ')}`).toHaveLength(1);
  });

  test('merely reading a chat does not promote it', async ({ page }) => {
    
    
    
    
    
    const order = await orderOfIds(page);
    const quiescent = order.filter((id) => id.startsWith('seed-'));
    expect(quiescent.length, 'need two settled chats to compare against').toBeGreaterThan(1);
    const [reference, target] = quiescent;

    await page.locator(`[data-chat="${target}"]`).click();
    await expect(page.getByTestId('transcript')).not.toBeEmpty();
    await page.waitForTimeout(600);

    const after = await orderOfIds(page);
    expect(after.indexOf(target), 'the chat that was read left the list').toBeGreaterThanOrEqual(0);
    expect(
      after.indexOf(reference),
      'reading a chat promoted it above one that was already there'
    ).toBeLessThan(after.indexOf(target));
  });
});
