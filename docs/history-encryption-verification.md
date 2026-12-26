# History encryption verification

## Scope and environment

Verification used synthetic conversation contents on 10 October 2026. The machine was an Apple M3 Max with 36 GiB of memory. Browser runs used Chrome for Testing 156.0.8078.4 through Playwright. Node benchmarks used Node 23.11.0 and fake-indexeddb, an in-memory implementation of the browser database API.

One MiB is 1,048,576 bytes. Processor percentages describe one core. Browser memory is the maximum sampled sum of resident memory across extension renderer processes. Shared pages can be counted more than once; this is not a measurement of application heap alone.

## Automated verification

`npm test` passed 827 tests in 62 files. Five tests in two files were skipped. `npm run build` passed. Vite retained its warning about the existing large side-panel bundle. A bundle inspection found migration-owner code only in the background bundle.

Regression coverage includes authenticated encryption and tampering, atomic revision publication, restart boundaries, readback verification, attachment restoration, tombstones, same-command retries, stale panel writes, concurrent append and truncate guards, settings cleanup locking, closed database recovery, and Chrome callback errors.

Panel coverage includes shared initial hydration, authoritative activation recovery, two initialization races, persistent save errors, retained destructive failures, targeted remote-conversation refresh, edits during background refresh, and mutation gating during initial adoption.

Independent review identified whole-history refresh on remote writes and lost edits during hydration. The final fix pass added targeted refresh and mutation gating with failing-then-passing regression tests. The reviewer established no critical issue. The final fixes were checked by tests and browser runs rather than a second independent review.

## Chromium measurements

| Synthetic history | Conversations | Time to verified completion | Average processor use | Peak renderer resident memory | Maximum initial panel task | Panel tasks above 50 ms after activation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 4.3 MiB | 150 | 18 s | 8.3% of one core | 329 MiB | none observed | 0 |
| 70.9 MiB, traced final build | 2,500 | 261 s | 7.8% of one core | 1,285 MiB | 205 ms | 0 |
| 102.1 MiB | 3,600 | 309 s | 6.9% of one core | 1,406 MiB | 120 ms | 0 |

The 150-conversation run stopped the worker during conversion, closed and reopened the panel, sent from a second panel, restarted the browser, and restored every conversation and the message sent during conversion. All 14 checks passed on the final build. A separate 30-conversation run also checked header bounds at 320 pixels with reduced motion and passed all 15 checks.

The 102.1 MiB run stopped the worker during preparation and passed all 13 checks. It restored 43,202 messages and 3,600 conversations. This run preceded the final two initialization-race guards; those guards passed dedicated regressions and the final full suite.

Every completed browser run checked removal of history fields from settings, empty plaintext staging, absence of plaintext markers in encrypted database records, the completion shield, restored messages and titles, and page errors. Reply latency during the 150-conversation final run was 64 ms; the 102.1 MiB run observed 49 ms against a local mock provider. These timings are not provider-network latency predictions.

An earlier 70.9 MiB run observed two post-activation panel tasks, up to 345 ms. Other large runs observed none. The initial harness transferred the entire source through one automation message; the revised harness uses 1 MiB pieces. The causal link to that intermittent observation remains unverified. The traced final-build 70.9 MiB repeat passed all 14 checks, including a second-panel append, and observed no post-activation long tasks. It restored 2,500 conversations and 30,002 messages. Tracing adds diagnostic overhead, so its duration is not directly comparable with untraced runs.

## Node measurements

The benchmark disables inter-batch pauses for throughput measurements. These timings include the simulated database and are not Chrome predictions.

| Workload | Legacy size | Preparation | Activation | Conversion | Restoration | Peak heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small conversations | 0.5 MiB | 80 ms | 2 ms | 2,848 ms | 142 ms | 44 MiB |
| Many conversations | 10.1 MiB | 195 ms | 5 ms | 8,637 ms | 201 ms | 68 MiB |
| One conversation, 4,000 messages | 9.7 MiB | 197 ms | 5 ms | 7,567 ms | 175 ms | 123 MiB |
| Attachments | 13.4 MiB | 64 ms | 6 ms | 447 ms | 38 ms | 93 MiB |

All four workloads reached completion. The combined run including the 100 MiB simulated workload exceeded ten minutes near 99% of one core and was terminated. Real Chromium completed the larger 102.1 MiB workload. The simulator's standalone paced CPU sample also reported about 100%; it measures a short database-heavy wake without the extension service's inter-wake delay and must not be used as the extension's processor estimate.

## Remaining limits

The initial legacy import still reads the old history from one settings value. It can briefly interrupt the panel and requires transient memory proportional to history size. The measurements do not establish a duration guarantee or a bound for larger histories.

Note 2026-12-06: since `f1e29ee`, the worker parses and stages the legacy value one conversation at a time and yields to the event loop between conversations. With `node scripts/benchmark-history-migration.mjs --sizes=100 --prepare-only --realistic` on Node 26.12, the longest event-loop stall during preparation of a 108.3 MiB history fell from 136 ms to 31 ms, and peak heap from 495 to 457 MiB. In Chromium 159 on the same day, 3,600 conversations of 102.1 MiB passed 13 of 13 checks before and after the change. The maximum initial panel task was 231 ms before and 233 ms after, peak extension renderer memory 2,469 and 2,712 MiB, and completion 431 and 424 s. The panel pause is therefore not caused by the worker's parse.

Note 2026-12-06, later: a Chrome trace of the first 20 s of the same 3,600-conversation run (`--trace-seconds=20`) attributes all eight panel tasks over 50 ms to saving the chat store. While history encryption is off, and until activation, every store update makes Zustand's persist middleware run `JSON.stringify` on the whole state, the 3,600 conversations included, and `chrome.storage.local.set` then serializes the resulting 102 MiB string. The stringify took 60 to 90 ms of each task, and the storage write tasks lasted 58 to 246 ms. One write is the deliberate save in `enableHistoryEncryption` before preparation; the three others came from the message the test sends during preparation, through `ensureActiveSession`, `addMessage` and `addMessageToSession`. The same writes follow every sent message in a large history without encryption, so the pause is a cost of the legacy settings blob, not of the import. After activation the blob no longer holds conversations, and the run measured no panel task over 50 ms.

Note 2026-12-06, panel opening: the browser script now times how long the panel takes to show the current conversation, first with the history in the settings blob and then, after reload, with the encrypted history. With 150 conversations (4.3 MiB) it took 176 and 180 ms from the blob against 855 and 858 ms encrypted, in two runs. With 3,600 conversations (102.1 MiB) it took 447 ms from the blob, with one panel task of 199 ms, against 7,412 ms encrypted, with no panel task over 50 ms. The encrypted panel reads and decrypts every conversation itself from IndexedDB before it shows the current one (`restore` in `src/services/historyReader.js`); which part of that path takes the time is not yet traced. The encrypted time may include starting the background worker again, which answers the status request sent first. Correction 2026-12-06: an earlier version of this note said the restore went through the background; the panel reads the repository directly (`readHistory` in `src/services/historyClient.js`). Correction 2026-12-06, later: the encrypted times in this note include up to about 450 ms of polling by Playwright locator waits; see the next note for frame-polled times.

Note 2026-12-06, faster encrypted restore: the script now checks for the conversation on every animation frame and reports times from the panel's navigation start (`cbc301a`). Measured that way on the previous restore, the encrypted panel showed the current conversation after 405 ms with 150 conversations and 6,485 ms with 3,600, against 155 and 437 ms from the blob. A step profile (`--restore-profile`) at 3,600 conversations and 46,802 records gave 2,059 ms for one read transaction per conversation against 305 ms for reading the stores in bulk, 2,363 ms for reading the key once per record, and 240 ms for decrypting every record in sequence. The restore now reads the key once, reads 100 conversations per transaction and decrypts the records of a conversation together (`b99d4f0`), and the panel decodes the current conversation on its own and shows it before the rest arrive (`7dc811f`). After these changes, the encrypted panel showed the current conversation after 136 ms and finished loading after 163 ms with 150 conversations; with 3,600 conversations it took 243 ms and 1,617 ms. Sending, editing and the history sidebar stay blocked until the whole history is loaded. Both runs passed 13 of 13 checks.

Truncating an unconverted conversation can understate displayed progress until finalization, because removed source bytes are not credited to the progress numerator. This deferred display issue does not bypass verification or restore deleted messages.

Older panels with ambiguous replacement edits receive an encrypted recovery conversation and an explicit error. The original conversation remains intact. Review the recovered copy before resuming migration.

The key remains in the browser profile. Drafts and saved instructions remain outside the protected scope. Removing application values does not establish physical disk or backup erasure, and automatic unlocking does not protect a stolen browser profile.

## Reproduction

Build before running the browser script. Do not replace `dist` while a browser run is using it.

- `npm test`
- `npm run build`
- `node scripts/benchmark-history-migration.mjs --sizes=small,10,single,images`
- `node scripts/e2e-history-encryption.mjs --sessions=150 --stop-at=conversion --close-panel --restart-browser --two-panels --artifacts=/tmp/upchat-history-ui`
- `node scripts/e2e-history-encryption.mjs --sessions=3600`
- `node scripts/benchmark-history-migration.mjs --sizes=100 --prepare-only --realistic`
- `node scripts/e2e-history-encryption.mjs --sessions=2500 --two-panels --trace=/tmp/upchat-history-trace.json`
- `node scripts/e2e-history-encryption.mjs --sessions=3600 --trace=/tmp/upchat-trace.json --trace-seconds=20 --task-log=/tmp/upchat-tasks.json`: traces the panel from navigation for 20 s and writes each preparation long task with its start time.
