// The window title names the focused pane's chat: `<chat title> · tophat`, plain `tophat` when it has none. The page derives it from
// layout.panels[layout.focused], so this pins the formatter and that the page wiring still reads the focused pane and the live title.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { documentTitle } from '../src/lib/core/title.js';

test('a chat title becomes the window title with the app name after it', () => {
  assert.equal(documentTitle('619 airport lease'), '619 airport lease · tophat');
});

test('whitespace is collapsed and an empty or missing title falls back to the app name', () => {
  assert.equal(documentTitle('  two\n  words  '), 'two words · tophat');
  assert.equal(documentTitle(''), 'tophat');
  assert.equal(documentTitle(undefined), 'tophat');
  assert.equal(documentTitle(null), 'tophat');
});

test('the page title follows the focused pane and a rename, not the first or last opened chat', () => {
  const page = readFileSync(new URL('../src/routes/+page.svelte', import.meta.url), 'utf8');
  assert.match(page, /focusedChatId = \$derived\(layout\.panels\[layout\.focused\] \?\? activeId\)/u);
  assert.match(page, /windowTitle = \$derived\(documentTitle\(state\.conversations\[focusedChatId\]\?\.title\)\)/u);
  assert.match(page, /<svelte:head><title>\{windowTitle\}<\/title><\/svelte:head>/u);
});
