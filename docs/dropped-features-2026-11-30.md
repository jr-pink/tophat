# Dropped-feature comparison: albot3 / albot5 / albot6 against ~/tophat (2026-11-30)

Written 2026-11-30 from pinkbot, read-only against albot-mac2 over the door. Compared:
- albot3-release-src on albot-mac2 (`docs/*.md`, `src/*`, `webchat/tests/*.spec.js`, `rev5/`, `docs/rev5-direct-parity.md`)
- albot6 on albot-mac2 (`~/projects/albot6`: PORT-STATUS.md, LEARNINGS.md, extensions/, and the live LaunchAgents)
- the Sept 2026 chat d9509130 (albot2 fixes the owner asked for repeatedly)
against `~/tophat/packages` on pinkbot (main of the tophat repo, 52 commits).

How to read the verdicts. "present" = a file or symbol with the same job found by grep in packages/ (excluding build dirs).
"partial" = the job exists in a different shape. "missing" = no grep hit for the concept in packages/. Grep presence is
not behavioural proof: no browser test was run. Where something is marked missing but albot6 runs it, the cause is that
albot6 keeps personal automation in extensions (`~/projects/albot6/extensions/*`) and tophat upstream is the stock product.

## 0. Structure: why most of albot3 is "not in tophat"

tophat is a different product from albot3: a scoped, encrypted memory (linknotes, push, pull, groups, hub) with a chat app
on top. albot3's personal exobrain (`src/mind`, `src/exobrain`, `src/automation`, `src/connectors`, `src/evaluation`,
`src/health`) was not ported into upstream; the personal parts run on albot-mac2 as albot6 extensions (`albot-ingest`,
`albot-mail`, `albot-beeper`, `albot-money`, `albot-sources`, `albot-pangea`, `albot-push`, `albot-misc`, `albot-services`,
plus `location`, `messaging`, `chat-tools`, `watch-capture`, `release-info`), whose jobs still run code from
`albot5/lib/albot3` and `albot6/lib/albot2` (PORT-STATUS.md, "Still running from albot5 lib/albot3").
So "dropped" below means: not in the tophat repo and not obviously replaced. Items that exist only as albot6 extensions on
albot-mac2 are labelled "albot6 only" (they are not lost, but a pinkbot or fresh tophat install does not get them).

## 1. Agent runtime and tools (albot3 rev5 / docs/rev5-direct-parity.md)

| Feature | Where it lived | In tophat | Priority |
|---|---|---|---|
| Foreground tool auto-background after 10 s ("Ns before this is backgrounded" ring) | Claude CLI harness behaviour mirrored by `webchat/src/lib/core/toolpatience.js` for tool `Bash`; the rev5/rev6 runner never had it | Was missing for `shell`; added 2026-11-30 in commit 5a54339 (`rev6/pull/tools.mjs`, test `packages/runner/test/shell-autobg.test.mjs`) | done |
| Background jobs (`shell background=true`, job_status/wait/cancel) | rev5 tools.mjs | present (rev6/pull/tools.mjs) | none |
| Move in-flight calls to a job when the owner speaks mid-call | rev5 interleaving doc | present (rev6/pull/loop.mjs `detachAll`) | none |
| Subagents Agent/agent_send/list/wait/cancel | rev5/agents.mjs | present (rev6/pull/agents.mjs) | none |
| Goals / goal hook | rev5/goals.mjs | present (rev6/pull/goals.mjs) | none |
| web_search / web_open / web_find (SearXNG, Brave, DuckDuckGo via r.jina.ai) | rev5 | present (rev6/tools/runner/web.mjs, all three providers found) | none |
| read_document (PDF/OCR/Office/ZIP, Beeper and Gmail attachments) | rev5/attachments.mjs | present (rev6/tools/runner/attachments.mjs) | none |
| mail_search/mail_read/mail_send, messages_recent | rev5/mail.mjs, messages.mjs | code present (rev6/tools/runner/mail.mjs, messages.mjs) but gated by config; NOT offered to a pinkbot-hosted chat, which reaches the Mac only through the shell door | high (task in progress: proxy home-host tools through the door) |
| browser_* and credential_* tools | rev5/browser.mjs, credentials.mjs | present (rev6/tools.json) | none |
| set_reasoning_effort, per-turn timing (first_token_ms, retrieval_ms, turn_ms), usage/cost | rev5/model.mjs | present (rev6/pull/call.mjs, wire.mjs, pull.mjs, prefetch.mjs) | none |
| MCP servers, native OpenAI web search | rev5 (documented "not implemented") | missing, never built | low |
| Stop-hook / gate machinery (`src/agent/gates.mjs`, gate-state, hook-io, sweep, classify, reconcile) | albot3 src/agent | partial: goal hook and HookCard UI exist; no gates, gate-state or sweep in packages/ | medium |
| Rust/native memory daemon, hotd | albot6 | present on albot-mac2 (hotd process on pinkbot too); outside this comparison | none |

## 2. Webchat UI (albot3 webchat/tests/*.spec.js, about 118 specs)

Most UI modules carried over under the same names (toolpatience, notes-doc, keys, tab-drag, TabStrip, PaneMenu, HookCard,
ThinkingCard, sidechat state, incognito, fast-mode in ChatHeader/ChatPane, dictation in Composer, math/katex in
core/math.js, stale-chunk handling in routes/+layout.svelte, resync in server/sse.js, warm child `runner.js` `warm()`,
upload `reservePaths` in Composer.svelte, sw-cache.js, reader-*, notes-*, panels/palette). Grep finds each; none was run.

| Area (albot3 spec) | In tophat | Note |
|---|---|---|
| Playwright browser e2e suite itself (about 118 specs: chat, sidechat-*, notes-*, reader-*, mobile-*, voice-*, leaks, cold-boot, wake, soak, machine-walk, deploy-freshness, upload-limits, tool-patience, hook-fold ...) | missing: tophat has 19 unit tests in webchat/test and no `*.spec.js` anywhere in the repo; AGENTS.md demands screenshot-based UI shipping instead | high: this is how albot2-era fixes got dropped silently |
| leak-probe / leaks.spec (listeners, timers, DOM, heap bounded across cycles) | missing (no leak-probe outside demo) | medium |
| cold-boot / wake (bounded boot slice, 120k-event replica responsiveness) | partial: reducer/events route exist; no budget test | medium |
| hidden-backlog (100 / 2,500 / 12,000 events while hidden; SSE resync) | partial: resync exists in server/sse.js; the three scenarios are untested | medium |
| ring-direction (ring empties clockwise from twelve) | present: ringDash in toolpatience.js and ToolCard.svelte | none |
| hook-fold (stop hook answered with tool calls is unfolded) | partial: HookCard has open/toggle; the unfold-by-content rule not found | low |
| notes-apple (circle markers, toggle todo under mouse, no layout shift) | partial: todo marker code in NotesEditor/notes-doc; behaviour untested | low |
| window-title (title follows the focused pane / rename) | partial: `document.title` only found in NotesEditor; no pane-title code found | medium (verify in browser) |
| sidebar-order (just-sent chat first; reading does not promote) | not found by grep (only unrelated hits) | medium (verify in browser) |
| quickswitch (cmd-1, recents, title-first, then full text) | partial: palette-recents.test exists; quickswitch spec behaviours unverified | low |
| reader-gestures (mouse drag then typed note; note on a browsed page saves it) | not found by grep | medium (verify) |
| visibility-return (reading position on un-hide) | partial: visibilitychange used in ChatPane and reading-trace | low |
| upload-limits / upload-choke (1.5 MB file, errno on refusal, at most two of three files) | partial: reservePaths exists; limits not found | low |
| emacs-keys, vim | present (core/keys.js, vim.js) | none |
| Whisper live preview cadence (about 250 ms, resident server, no leaked whisper servers) from the Sept chat | partial: speech/recognition.mjs, live-runs.js, voice-handsfree.test; resident-server and leak test not found | medium |
| input-provenance (typed vs dictated record behind a flag) | present: core/input-provenance.js | none |

## 3. Personal automation and sources (albot3 src/automation, connectors, mind, exobrain, health, evaluation)

| Feature | albot3 module | tophat repo | albot6 on albot-mac2 |
|---|---|---|---|
| Daily brief (brief, delivery runtime, brief store/evidence) | src/automation/brief*.mjs | partial: `webchat/src/lib/server/brief.js`, brief UI routes; no delivery/evidence/spike modules | not an extension; unverified whether it runs |
| Mail triage, judgement, forward, hygiene, profiles, replay | automation/mail-*.mjs | missing | albot-mail extension: mail-hygiene-sweep, caltech-mail-sweep, gmail-pdf-filer, harrison-daily-monitor, calendar-agreements run (albot6 only) |
| News, feeds | automation/news.mjs, feeds.mjs | missing | `feeds-poll` job (albot6 only) |
| Discord inbound, bot, digest | automation/discord-inbound.mjs | missing | discord-bot service, discord-digest (albot6 only) |
| Archive worker / document filing | automation/archive-*.mjs, document-filing.mjs | missing | gmail-pdf-filer only |
| Apple Health, Google Timeline, location, photos library, audio recordings, literature, screen-memory export, retained history | src/connectors/* | missing (only sources/adapters apple, beeper, gmail, imap, imessage, jsonl, http-pulls) | location extension, photos-export-stream, oura/toggl/hevy/call-history ingests, albot-mic (albot6 only) |
| Entity/graph "mind" (resolve, merge, link, pages, significance, heal) | src/mind/* | replaced by linknotes + push + pull memory | not needed |
| Exobrain tick/arrivals/ledger | src/exobrain/* | replaced by push plane | not needed |
| Actions store/proposals/reconcile machine | src/actions/* | missing (no action ledger) | unknown |
| Evaluation / memory-bench / ablation / request-census / nightly | src/evaluation, src/eval | missing | nightly-understanding, evaluation-prune jobs (albot6 only) |
| Health machine, watchdog, repair, log-rotate | src/health/* | partial: upkeep package, tophat-upkeep | health, ram-watchdog, log-rotate jobs (albot6 only) |
| TTS / speech synthesis | src/speech/synthesis.mjs | missing (only recognition.mjs) | `tts` service (albot6 only) |
| Understanding (creation, update, brief, taste fork) | src/understanding/* | missing (only references in call.mjs, senses.mjs) | nightly-understanding job |
| Setup/cutover/migrate tools | src/setup/* | replaced by `tophat setup`, `tophat update` | not needed |
| Heartbeat, beeper response badges | albot6 push jobs | n/a | albot6 only |

## 4. Top 15 missing or weak items, in order

1. No Playwright e2e/regression suite in tophat (albot3 had about 118 specs); the cause of fixes reappearing as dropped.
2. Home-host tools (mail_*, messages_recent, vault, browser) are not carried to pinkbot-hosted chats; only a shell door (task in progress, other subagent).
3. 10 s auto-background of foreground shell calls: fixed 2026-11-30 (5a54339), not yet live until runners restart.
4. Pane/window title follows focused chat (window-title spec): not found in tophat.
5. Sidebar order stability (just-sent chat first, reading does not promote): not found.
6. Reader gestures (drag then typed note, note on browsed page): not found.
7. Whisper live preview cadence and resident-server/no-leak guarantees: only partly present, untested.
8. Leak-probe tests (listeners, timers, DOM, heap): missing.
9. Cold-boot and 120k-event replica responsiveness budgets: untested.
10. Hidden-tab backlog scenarios (100 / 2,500 / 12,000 events): untested.
11. Stop-hook gates/gate-state/sweep machinery: only the goal hook exists.
12. Mail triage, mail forward and mail judgement automation: absent upstream; albot6-only.
13. Daily brief delivery runtime and evidence: only the brief UI/server shell exists.
14. Connectors: Apple Health, Google Timeline, location, literature, screen memory, audio recordings: absent upstream; mostly albot6-only.
15. Evaluation and memory-bench suites (ablation, request census, nightly): absent.

## 5. What this report did not do

- No browser was driven; every UI verdict is by grep and file names.
- albot2-era knowledge titles/findings (the Sept chat asked a subagent to list every requested fix) were not enumerated one by one;
  only the chat text and the albot3 spec list were used as the checklist. A fix-by-fix pass needs the albot2 knowledge graph
  (`~/projects/albot2/knowledge/memory`) read in full.
- Whether albot-mac2's brief delivery and the "albot6 only" jobs are running correctly was not tested; only their LaunchAgent labels were seen.

## 6. albot2 fixes (owner-requested), checked against tophat

Source of the list: the albot2 knowledge index `knowledge/memory/indexes/titles.md` on albot-mac2 (482 KB; about 60 titles matching "fix/regress" plus webchat words were read), plus the 2026-09-25 owner message in chat d9509130 ("why do we keep dropping these fixes that happened in Albot2 ... full feature parity"). The categorization subagent that message asked for left no findable report (no `albot2-parity-audit` file found under `~/.local/share/albot3`; the memory entity naming it has no readable body). Method for each row: grep for a symbol or behaviour in `~/tophat/packages/webchat/src`, `packages/runner/rev6` and `packages/webchat/test`. "Present" means the code for the behaviour exists. It does NOT mean the albot2 regression test exists: tophat has 19 webchat tests against albot2/albot3's roughly 118 Playwright specs, and none of the specs below were run. Nothing here was verified in a browser.

### Present in tophat code (behaviour found by grep)

| albot2 fix (title id) | Evidence in tophat |
|---|---|
| Typed prompt must not be lost when the server is down: persist before attempt (01MANEVERLOSEUSERDATA, 01MAWEBCHATINTERRUPTREPLAY) | `ui/Composer.svelte` outbox note ("N messages waiting to send"), `ui/RetryNotice.svelte` keeps the action in the outbox, `core/host-notes.js` offline-first outbox. Whether the send path writes synchronously to localStorage as albot2 required: unverified. |
| First-token watchdog that does not kill a healthy cold start (01MEATHIRTYSECONDFIRSTTOKENBAR..., 01MBCHECKEDMACHINE...) | `server/session-machine.js`: `DEADLINES.FIRST_OUTPUT` 120 s base, `firstOutputMs()` grows it up to `FIRST_OUTPUT_MAX` 600 s. |
| Whisper servers must not leak or double-spawn (owner 2026-09-25; 01MGNTHEHARNESSWASSPAWNINGTHELEAKEDSERVERS...) | `services/voice/server/whisper-service.js`: `spawned` map, `alreadyStarting(port)`, `reapUnserving()` (kills a server that never answered, not one that does), fixed `FINAL_PORT` 8824 and `LIVE_PORT` 8825, a comment about test-spawned servers. |
| Live dictation preview every 250 ms with a two-tier (live then accurate) decode (01MEDICTATIONWAITEDONADECODE...) | `services/voice/core/dictation-window.js` `PARTIAL_MS = 250`, `ui/DictationMic.svelte` `pollPartial`, `core/dictation.js` (live words land, clip upload follows), `core/dictation-health.js`. Cadence under load is not measured. |
| Drop a document anywhere in a chat pane attaches it (01MCDROPANYWHEREAWAITSDEPLOY) | `ui/ChatPane.svelte:1268` passes `dropZone={paneEl}` to `Composer.svelte`, which attaches dragenter/over/drop to that zone. |
| Newest-N window plus an explicit way back to older events (01MDACAPPEDREADMUSTSAYWHICHENDITKEEPS) | `core/conversation-window.js`, "load earlier" in `core/reducer.js` and `client/replica.js`. |
| Event stream that dies must resume, not drop queued replies (01MGTHEREPEATEDQUESTIONWASADROPPEDSSESTREAM...) | `server/live-feed.js` cursor `<boot>:<n>` with Last-Event-ID, `engine/core.js` EventSource with resume from the store's high mark. |
| Two compactions must not queue (albot2 compaction-queue spec) | `server/session-machine.js:431` flags "two compactions queued". |
| Markdown heading and list block splitting (01MAMARKDOWNHEADINGBLOCK) | `core/markdown.js` and `core/markdown.test.js`. |
| Fold state is the reader's decision and survives (albot2 fold fixes) | `ui/ChatPane.svelte` fold ids read back, `ui/Transcript.svelte` `foldedIds`; `NotesEditor.svelte` "the motion is only ever the toggle's, never his reader's". The specific rule "never fold the tool-call under a reading user" (01MBFOLDWAITSFORTHEREADER): unverified. |

### Missing or unverified in tophat (what to do first)

1. **Regression specs for all of the above.** albot2 specs with no counterpart in tophat: `leaks.spec`, `soak.spec`, `leak-probe.mjs`, `hidden-backlog.spec`, `cold-boot.spec`, `nightly-latency-interaction.spec`, `ring-direction.spec`, `compaction-queue.spec`, `scroll-stability.spec`, `sidebar-order.spec`, `sidechat-*.spec`, `emacs-keys.spec`, `mid-turn-delivery.spec`, `hook-fold.spec`, `new-chat-idempotent.spec`. Every fix above can silently regress again, which is the owner's complaint.
2. **Idle-tab leak guard** (01MGTHEFOLDBUDGETFIXISCOMMITTEDANDWANTSAFRESHBUILDSOAK): albot2 found a fold budget counting items while the per-event id set grows unchecked. I found no fold budget in tophat and no soak or leak probe. Unverified whether the bug exists in tophat's reducer.
3. **Scroll-correction self-read** (01MDACORRECTIONTHATFIRESITSOWNREAD..., 01MCTHEBANDWASACONSTANT...): the follow band is `core/follow.js`; I did not check that it samples height instead of a fixed 120 px band or guards its own scrollTop write. Unverified.
4. **Backdrop-filter containing block trap** (01MCBACKDROPFILTERTRAPSFIXED): `backdrop-filter: blur(12px)` is used by `NotesBar.svelte`, `ChatHeader.svelte`, `Composer.svelte`. A `position: fixed` click-out nested inside one of them would be clipped to it. I did not check for such a nesting.
5. **Escape on a margin note must clear the selection and focus the composer** (01MDESCAPECLEAREDTHEBOX...): `ChatPane.svelte` calls `removeAllRanges()` in several places; the exact Escape path was not traced.
6. **Caret with three tiers: starting / child up / streaming** (01MDONECARETCANNOTSAYWHICHHOPISSLOW): tophat's run states are `queued, starting, thinking, running`; whether the caret distinguishes "child up" from "streaming" was not checked.
7. **Interaction budget: something visible within 200 ms of any input** (owner 2026-09-25): no budget spec in tophat; `client/interaction.js` records `over_budget` handlers, which measures but does not gate. This is the owner's stated rule.
8. **Scheduled/hot-swap webchat deploy that fixes and relaunches instead of skipping** (01MCWEBCHATNIGHTLYRESTARTOWNER, 01MEDEPLOYNEEDSARESTARTNOTAHOTSWAP): `server/code-shape.js` has the hot-swap shape check; the 04:00 deploy job and its red-suite behaviour live in albot3/albot6, not in tophat. Not verified on pinkbot.
9. **Gmail 404 double-read, queue-head poison handling, Finder sidebar entry, Beeper WeChat**: these are albot3 or personal-pipeline items, not tophat product; they run as albot6 extensions on albot-mac2 if at all.

### Not done in this pass
- The roughly 5,000 albot2 commits and the 4.6 MB `findings.md` were not read; only title-level fix lines were. A complete list of every owner request needs an index of owner messages across albot2 chats, which I did not build.
- No spec was run and no browser was driven.

## 7. Corrections after verification (2026-11-30)

Three items in section 1 were grep misses and are present in tophat: window title follows the focused pane (src/routes/+page.svelte, core/title.js), sidebar order (core/reducer.js activeAt on message.user only; core/frecency.js), and reader drag-then-note plus a note on a browsed page (reader/+page.svelte, makeHighlight). The e2e specs in packages/webchat/tests-e2e pass 7 of 7 headless for reader-gestures, window-title and the two reading sidebar-order tests. Fixed or added since: shell auto-background (5a54339), home-host tools for pinkbot-hosted chats (ce7ad2d, stateful 2f761c5), fold hold while reading (23a9525), 200 ms slow_response report and portalled overlays (5bd312f), Playwright harness (bd3aa6a). Still not ported: the two sidebar-order specs that send a message (need a fake runner), the other ~115 albot3 specs, mobile and WebKit projects, leak, cold-boot and soak suites.
