# tests-e2e: browser end-to-end specs for the webchat

Playwright specs that drive the real built webchat in headless Chromium. Ported from an earlier suite
(an earlier webchat test suite) on 2026-11-30; tophat had no browser suite before this.

## Run

```
cd packages/webchat
npm install                # @playwright/test 1.62.1 (devDependency); its browser is the cached chromium-headless-shell revision 1234
npm run e2e:build          # vite build into build.e2e (a scratch store; never the live one)
npm run e2e                # or: npx playwright test tests-e2e/window-title.spec.js
```

Playwright finds its browser in `~/Library/Caches/ms-playwright`. If revision 1234 is missing, `npx playwright install chromium-headless-shell` fetches it.

## How it is isolated

- `fixtures.js` starts one real `node serve.mjs` per spec file, on a port the kernel hands out (`harness.mjs claimPort`), and stops it when
  the next file starts or the worker ends.
- Each server has its own scratch directory `<tmp>/tophat-e2e-<port>` (state dir, store, uploads, vault, `HOME`), seeded by `seed.mjs`
  (40 short chats over nine days plus a 400-turn chat), and removed afterwards (`WEBCHAT_KEEP_TEST_DATA=1` keeps it).
- The server environment is built from scratch (`hermeticBase`): no inherited `TOPHAT_*` or `WEBCHAT_*`. A suite run from inside a live
  instance otherwise inherits its passkey sign-in and its store (this was the first failure while porting: every page was a sign-in screen).
- Auth is off (`WEBCHAT_AUTH_DISABLED=1`), loopback only.

## Specs

| spec | covers |
|---|---|
| `reader-gestures.spec.js` | a real mouse drag, then a typed note, Enter keeps it; a note on a page that was only browsed to saves the page |
| `window-title.spec.js` | the window title is `<chat> · tophat` for the focused pane, follows pane focus (Ctrl-Q h opens the second pane), and follows a rename |
| `sidebar-order.spec.js` | the list does not re-sort while a chat is read, and reading a chat does not promote it |

## Not ported (yet)

- The two sidebar-order specs that send a message (the just-sent chat is first, and stays first while the reply streams) need a fake
  runner behind the server. The earlier suite used a fake `claude` CLI (`fake-claude.mjs`); tophat's runner is different and needs its own stub.
- Everything else in the earlier suite roughly 118 specs (mobile projects, soak, leak probes, cold-boot budgets, voice, notes). Port by area, one spec file
  at a time; the harness here is the part they all share.
- `playwright.config.js` has one desktop project only.

## Changing it

Add a `*.spec.js` here importing `{ test, expect }` from `./fixtures.js`; seed more data in `seed.mjs` (same `openStore` API as the server).
A new spec file gets its own server for free. Rebuild with `npm run e2e:build` after changing app code.
