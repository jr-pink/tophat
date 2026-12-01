import { expect, test } from './fixtures.js';
import { waitForBoot } from './helpers.js';

const panes = (page) => page.getByTestId('pane');
const rows = (page) => page.getByTestId('chat-row');


const titleOf = (page, index) => panes(page).nth(index).getByTestId('chat-name').innerText();

test.describe('the window title names what he is working on', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?stay');
    await waitForBoot(page);
  });

  test('opening a chat, and then another, puts each name in the window title', async ({ page }) => {
    await rows(page).nth(0).click();
    const first = await titleOf(page, 0);
    await expect(page).toHaveTitle(`${first} · tophat`);

    await rows(page).nth(2).click();
    const second = await titleOf(page, 0);
    expect(second).not.toBe(first);
    await expect(page).toHaveTitle(`${second} · tophat`);
  });

  test('moving focus between two panes follows the focused one', async ({ page }) => {
    await rows(page).nth(0).click();
    const left = await titleOf(page, 0);
    // tophat's panes are driven by the Ctrl-Q prefix (core/keys.js PANE_CHORDS): Ctrl-Q h opens a new chat in a pane beside this one.
    await page.keyboard.press('Control+q');
    await page.keyboard.press('h');
    await expect(panes(page)).toHaveCount(2);

    const right = await titleOf(page, 1);
    await expect(panes(page).nth(1)).toHaveAttribute('data-focused', 'true');
    await expect(page).toHaveTitle(`${right} · tophat`);

    
    await panes(page).nth(0).getByTestId('chat-toolbar').click();
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'true');
    await expect(page).toHaveTitle(`${left} · tophat`);

    await panes(page).nth(1).getByTestId('chat-toolbar').click();
    await expect(page).toHaveTitle(`${right} · tophat`);
  });

  test('renaming the focused chat rewrites the window title without a click elsewhere', async ({ page }) => {
    await rows(page).nth(0).click();
    const before = await titleOf(page, 0);
    await expect(page).toHaveTitle(`${before} · tophat`);

    await panes(page).nth(0).getByTestId('chat-title').dblclick();
    const field = panes(page).nth(0).getByLabel('Chat title');
    await field.fill('619 airport lease');
    await field.press('Enter');

    await expect(page).toHaveTitle('619 airport lease · tophat');
  });
});
