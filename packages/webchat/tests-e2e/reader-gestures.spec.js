import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures.js';

// The gestures a hand actually makes: a mouse drag over the words rather than a Range built in
// script, and a note on a page he has only browsed to. A note typed after a real drag was being
// lost, and no scripted-selection test could see it.
const FIXTURE = fileURLToPath(new URL('./fixtures/reader/mindingourway-half-assing.html', import.meta.url));
const POST_URL = 'https://mindingourway.com/half-assing-it-with-everything-youve-got/';

async function importFixture(page) {
  const html = readFileSync(FIXTURE, 'utf8');
  await page.goto('/reader');
  const id = await page.evaluate(async ({ url, html }) => {
    const response = await fetch('/api/reader/import', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, html })
    });
    return (await response.json()).id;
  }, { url: POST_URL, html });
  await page.evaluate(async (docId) => {
    const body = await (await fetch(`/api/reader/notes?doc=${docId}`)).json();
    for (const note of body.highlights || []) {
      await fetch(`/api/reader/notes?id=${encodeURIComponent(note.id)}`, { method: 'DELETE' });
    }
  }, id);
  await page.goto(`/reader?doc=${id}`);
  await expect(page.locator('.content p').first()).toBeVisible();
  return id;
}

/** Drag across the first line of a paragraph the way a hand does. */
async function dragSelect(page, nth = 0) {
  const box = await page.locator('.content p').nth(nth).boundingBox();
  await page.mouse.move(box.x + 4, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + Math.min(320, box.width - 10), box.y + 8, { steps: 12 });
  await page.mouse.up();
  return page.evaluate(() => String(window.getSelection()));
}

const painted = (page) => page.evaluate(() => CSS.highlights.get('reader-yellow')?.size || 0);
const notes = (page) => page.evaluate(async () => (await (await fetch('/api/reader/notes')).json()).highlights);

test('a mouse drag, a typed note, Enter: the note is kept', async ({ page }) => {
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(String(error)));
  await importFixture(page);
  const quote = await dragSelect(page);
  expect(quote.length).toBeGreaterThan(5);
  await expect(page.getByTestId('reader-popover')).toBeVisible();

  await page.keyboard.type('dragged and typed');
  const box = page.getByTestId('reader-quicknote');
  await expect(box).toBeVisible();
  await expect(box.locator('textarea')).toHaveValue('dragged and typed');
  await page.keyboard.press('Enter');
  await expect(box).toHaveCount(0);

  await expect.poll(async () => (await notes(page)).some((row) => row.note === 'dragged and typed')).toBe(true);
  await expect.poll(() => painted(page)).toBe(1);
  await expect(page.getByTestId('reader-error')).toHaveCount(0);
  expect(errors, 'nothing may be thrown on the way').toEqual([]);
});

test('a note on a page he only browsed to is kept, and the page is saved', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const html = readFileSync(FIXTURE, 'utf8');
  const OTHER = 'https://example.org/a-page-he-is-browsing/';
  await page.route('**/api/reader/read', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (body.warm) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        saved: false,
        page: {
          url: OTHER,
          title: 'A page he is browsing',
          byline: 'Nate Soares',
          words: 2000,
          html: html.slice(html.indexOf('<body')).replace(/<\/?body[^>]*>/gu, '') || '<p>Some words to select here for the note.</p>'
        }
      })
    });
  });
  const savedId = await importFixture(page);
  await page.route('**/api/reader/save', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ id: savedId, saved: true })
  }));
  await page.goto('/reader');
  await page.getByTestId('reader-omni').fill(OTHER);
  await page.getByTestId('reader-omni').press('Enter');
  await expect(page.locator('.content p').first()).toBeVisible({ timeout: 15_000 });

  await dragSelect(page);
  await expect(page.getByTestId('reader-popover')).toBeVisible();
  await page.keyboard.type('hmm, a note on a browsed page');
  await expect(page.getByTestId('reader-quicknote').locator('textarea')).toHaveValue('hmm, a note on a browsed page');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await notes(page)).some((row) => row.note === 'hmm, a note on a browsed page'), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => painted(page)).toBe(1);
  expect(errors).toEqual([]);
});
