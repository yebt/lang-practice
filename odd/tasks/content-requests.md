# content-requests

**Objective**: ask for a lot of content at once, let the server prepare it in the background, correct it, and bring in content made elsewhere.
**User request (2026-12-15)**: choose several kinds (words, lessons, variations) and several difficulties in one go; separate viewing a topic from generating; a queue with retry that keeps working without the app; view the syllabus and ask for corrections or more content; import lessons and words from a template that the user gives to another AI, pasting text or loading a file.
**Branch**: `feature/content-requests`. Delivery `exception-ok`; the user asked for pushes to `main` when work is finished. RDD off.

## Tasks
- [x] C1 Import: template, parser, preview and screen; works offline (delegated)
- [x] C2 API: persistent queue of content orders, worker, retry and cancel (delegated)
- [x] C3 Web: topic view without generation, prepare screen, queue screen, offline outbox (delegated)
- [ ] C4 API: change proposals for a topic from a free-text request (delegated)
- [ ] C5 Web: review and apply proposals; edit the syllabus by hand (delegated)
- [x] C7 Expected waits: the server remembers how long each model really takes per action; the app says so before and during a request, and warns about slow or free models (delegated with C2 and C3; asked by the user on 2026-12-15). Server half done in e739e41; web half with C3.
- [ ] C6 Full E2E, docs, push (parent)

## Decisions
- **Order**: `{ id, topic (existing id or name), kinds[], difficulties[], amount, instructions }`. The client makes the id, so sending it again after a lost connection never duplicates it.
- **Tasks**: an order becomes a syllabus task when the topic has none, then one task per kind and difficulty: words, lessons, variations, each from easy to hard, so lessons can use the new words. A level that the syllabus does not have is skipped and says so.
- **Amount**: one batch of 10, or until the level is covered, with a limit per task so that one order cannot spend without end.
- **Queue on the server** (SQLite, outside sync): survives restarts and closed phones. Temporary failures retry by themselves a few times; the rest wait for "Reintentar". Finished tasks keep what they stored even if a later one fails.
- **Offline**: orders wait on the device and are sent when the connection returns.
- **Corrections are proposals**: the AI never changes existing content by itself. The learner sees each change and accepts or rejects it. Deletions are tombstones, so history stays.
- **Import** is validated on the device with the same rules as generated exercises, shows a preview, and skips what already exists. Nothing is stored before confirming.

## Acceptance
1. First contact with a topic: choose words + lessons and easy + medium, send once, close the app; on return the content is there.
2. A failed task can be retried alone; a server restart loses nothing and duplicates nothing.
3. An order made offline is sent once when the connection returns.
4. Opening a topic shows syllabus, lessons (also finished ones, to repeat) and words; generating has its own screen.
5. "Agrega más palabras de cocina" or "quita este punto" gives a reviewable proposal or a new order.
6. The app gives a template to copy; its result, pasted or loaded as a file, even inside a code block, is previewed and imported; invalid items are explained and do not block the rest.
7. Choosing or using a slow model says how long it usually takes, from measured times; without measurements, a free model says that it may take longer.

## Progress and evidence
- C1: d2d6382 (delegated), rebased on the faster-generation work. RED observed. `bun test` 558 pass, typecheck, format and build clean; import browser script 8/8 (paste, reimport, file, offline, undo, malformed, clipboard fallback, 360px and desktop in both themes), re-run by the parent on the combined code. Not tested: real phones; ChatGPT output beyond the realistic samples in the tests.
- C2 + C7 server half: e739e41 (delegated direct; writer trigger: 2+ non-trivial files). RED observed (missing modules, then missing `preference`), then GREEN. `bun test` 594 pass, 0 fail; `bun run typecheck` clean in all four packages; `bun run format:check` clean; `bun run build` ok. Smoke on port 4399 with a scratch database and no key: order created (201), resent with the same id (200, one order listed), syllabus failed once with `ai_disabled` and held the order without spinning (one log line), foreign origin 403, cancel cancelled every queued task, delete 204. Size: about 1,000 source lines and 720 test lines, over the 400-line heuristic because the store, worker, routes and timings only work together; recorded as `exception-ok`.
  - Decisions: kinds reuse `generationKindSchema` (`words`, `lesson`, `variations`), not `lessons`. `amount` is `batch` (one round of 10) or `cover` (until covered, at most 4 rounds). Transient means `ai_unavailable` or `ai_rate_limited`; retries after 15 s, 1 min and 4 min. A failed syllabus, `ai_disabled` or `ai_rejected` hold the rest of the order; tasks failed for the key are requeued when the settings change. Other failures let the next tasks run. `instructions` reach the model as a `preference` field in the data block, with a prompt rule that it never overrides the rules. Timings keep the last 50 calls per model and action (median and p90) plus a total count, in a global `ai_timings` table; every answered call is measured, including repairs.
  - API for C3: `POST /api/queue/orders` (201 new, 200 existing), `GET /api/queue/orders`, `GET /api/queue/orders/:id`, `POST .../:id/retry`, `POST .../:id/tasks/:taskId/retry`, `POST .../:id/cancel`, `DELETE .../:id` (204, or 409 with pending tasks), `GET /api/queue/timings`. Schemas in `packages/contracts`: `contentOrderRequestSchema`, `contentOrderSchema`, `contentOrdersResponseSchema`, `aiTimingsResponseSchema`.
  - Not tested: a real OpenRouter run of the queue; the direct `/api/ai/generate` endpoints are unchanged and their tests pass.
- C3 + C7 web half: 0058e05 (delegated direct; writer trigger: 2+ non-trivial files). RED observed (missing `lib/queue/*` modules), then GREEN. `bun test` 618 pass, 0 fail; `bun run typecheck` clean in all four packages; `bun run format:check` clean; `bun run build` ok; impeccable detector on the changed screens: no findings. Browser script `queue/web.mjs` 8/8 (new topic order words + lessons in easy + medium with progress, Inicio line, badge and «Ver»; topic view with plan, lessons, words and «Repetir» on a finished lesson; measured wait; failed task with its reason and «Reintentar»; slow task with elapsed time and «más de lo normal»; offline order «en el dispositivo» sent exactly once; 360 px levels in one column, no overflow; screenshots at 360 px and desktop in both themes), console clean. Full e2e 11/11 after moving its topic flows to Prepare and Pedidos, and after updating the upgrade check to schema version 3 (added by C2). Parent re-ran `bun test` (618 pass) and typecheck, and viewed the Preparar and Pedidos screenshots.
  - Decisions: every new order goes through the Dexie `outbox` first, also online, so one path serves both cases; `validation` and `not_found` keep the order with its reason until the learner removes it. Polling every 4 s while an order is pending, then 15 s up to 5 min, never hidden or offline. Ended orders are noticed against the last list cached in `localStorage`, so one that ended with the app closed is told on the next open. «Seen» is per device.
  - Deviations from the brief: «Cantidad» is «Una tanda» or «Hasta cubrir el nivel» (the API has `batch`/`cover`, not a number); the topic field is a text input with a `datalist`, because the Combobox drops free text on blur; the «Ya tienes X. ¿Usarlo?» match is local (slug and plural stem), and the server still resolves semantic matches when the order is sent by name; the topic route stays `#/temas/:id`; Lecciones and Palabras stay in one column on desktop (the main column is 48rem). Removed: `KindChoice`, `CoverageStrip`, `topic-tasks.ts`, `levelNote` and `coverageMessage` with their tests.
  - Size: about 1,400 authored lines with tests, over the 400-line heuristic, because removing generation from the topic view only works together with Prepare, Pedidos and the outbox; recorded as `exception-ok`.
  - Not tested: real phones; Web Notifications (not wanted); a real OpenRouter run.

