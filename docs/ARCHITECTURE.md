# Architecture

Local-first: the browser (later a Capacitor shell) owns a full copy of the data and practises without a network. The API stores the durable copy, the vectors and the graph, and is the only holder of the OpenRouter key.

```
apps/web   Svelte 5 + Dexie (IndexedDB)  ──sync──▶  apps/api   Hono + SQLite + sqlite-vec ──▶ OpenRouter
     └──────────── packages/engine (pure TS: grading, scheduling, lessons) ────────────┘
                   packages/contracts (zod schemas; single source of truth)
```

## Decisions

| Decision | Reason |
|---|---|
| Practise *senses*, not words | `call` (noun) and `call` (verb) are remembered separately. |
| Scheduling state is replayed from `reviews` | Reviews are the only truth, so two devices can never disagree on a card. |
| Last write wins per row by `updatedAt`, tombstones for deletes | Enough for one person on several devices. |
| One SQLite file: rows, vectors, edges | No services to run; `apps/api/src/ports.ts` isolates it for a later move. |
| Grading is local and deterministic | Feedback must be immediate and work offline. AI only explains. |
| `user_id` on every server table | Login can be added without a data migration. |
| Svelte instead of React | Compiled, small runtime; plain DOM inside Capacitor. |
| TypeScript 6 | `svelte-check` 4.8 does not accept TypeScript 7.0. |

## Sync

`POST /api/sync` sends dirty rows and receives every row with `rev > cursor`.

- Each accepted write gets the next server `rev`. An incoming row wins only if its `updatedAt` is greater than the stored one.
- A rejected row makes the server bump the stored row's `rev`, so the losing client receives the winner.
- An identical `updatedAt` is an idempotent replay: no write, no bump.
- `serverId` identifies the database. On mismatch the server answers from cursor 0 and the client marks all its rows dirty, so a lost server database is rebuilt from the client.
- The client clears a dirty mark only if the row did not change while the request was in flight, and never overwrites a dirty row with an older one.

## Engine API (`@lp/engine`)

```ts
itemKey(ref: ItemRef): string                      // 'sense:<id>:en_es'
normalizeAnswer(text: string): string
slugify(text: string): string
interface Knowledge extends Changes {}             // live rows; same shape as a store snapshot
interface Question { ref: ItemRef; prompt: string; label: string | null; hint: string | null;
                     instruction: string; options: string[] | null; expected: string[] }
buildQuestion(ref: ItemRef, k: Knowledge): Question | null     // null if the item no longer exists
grade(answer: string, q: Question): { verdict: Verdict; expected: string[];
                                      otherUse: { label: string | null } | null }
interface CardState { key: string; ref: ItemRef; due: number; stability: number; difficulty: number;
                      reps: number; lapses: number; retrievability: number }
replayCards(reviews: Review[], now: number): Map<string, CardState>
conceptMastery(k: Knowledge): Map<string, number>              // 0..1, BKT
computeCoverage(topicId: string, kind: GenerationKind, k: Knowledge): Coverage
buildLesson(o: { mode: LessonMode; topicId: string | null; size: number; now: number;
                 random: () => number }, k: Knowledge): ItemRef[]
summarize(k: Knowledge, now: number): { due: number; fresh: number; learned: number; accuracy: number | null }
inspectExercise(raw: ExerciseContent, random: () => number):   // the rules of a valid exercise
    { content: ExerciseContent; issue: null } | { content: null; issue: ExerciseIssue }
```

- **Ambiguity label**: for `en_es`, `label` is the part of speech (Spanish name) only when the entry has senses with different parts of speech; if two senses share it, the definition goes in `hint`. For `es_en`, show it when that Spanish text belongs to senses with different parts of speech.
- **Synonyms**: for `es_en`, every entry having that translation with the same part of speech is accepted.
- **Verdict**: normalization ignores case, accents, punctuation, spacing, English contractions, a leading `to` on verbs and leading articles. One typo in words of 5+ letters is `almost`, unless the typed word is another known word or the item practises grammar (exercises), where it is `wrong`.
- **Other use**: a vocabulary answer that is not `correct` but exactly matches another sense of the prompt sets `otherUse`, with that sense's part of speech, or a null `label` when only the hint tells them apart. The app then points it out and asks again without storing a review.
- **FSRS rating**: wrong → Again, almost → Hard, correct → Good, overridden → Good. Fuzz is off so replays are identical.
- **Lesson mix**: overdue by lowest retrievability, then weak concepts and graph neighbours of recent failures, then new items; interleaved so the same entry or concept is not consecutive.
- **Coverage**: per difficulty, `min(existing, target)` summed over concepts, divided by the target total. Covered at 0.9. `variations` counts only exercises with `isVariation`. A level without targets counts as covered, so it is never recommended, and has `isApplicable: false`; a topic without concepts has ratio 0.

## Knowledge graph

Nodes are topics, concepts, entries, senses and exercises. Structural edges are derived from row references; semantic ones (`synonym`, `confusable`, `prerequisite`…) are rows in `edges`. Traversal uses a recursive CTE.
Vectors find what the graph does not link: a topic requested with other words, or generated content that repeats existing content.

## AI requests

- **Reasoning**: many models reason at length by default, which the learner spends waiting. Each request asks for the `low` effort, or the closest the model accepts according to OpenRouter's model list; not `none` when there is a choice, because a wrong exercise teaches something wrong. A model whose reasoning is off by default gets nothing, since any request would turn it on. Without that list the request goes out as it is.
- **Batches**: from 6 items on, words and exercises are written by two requests at once, each with its own half of the concepts because neither sees the other's output. A single concept stays in one request. If one fails, what the other wrote is used.
- **Log**: every call prints one line with action, model, time, tokens and outcome. Never the key, the prompts or the learner's text.

## Import

The learner asks another AI for content with a prompt the app writes, and brings the answer back as text or as a file (`#/importar`). Everything happens on the device, so it works offline and without a key.

- The format is `importFileSchema` in `packages/contracts`: `{ format: "cuaderno-ingles", version: 1, topics: [{ name, concepts, words, lessons }] }`. The prompt embeds the format, the exercise rules and one example; a test imports that example and expects no warning.
- Reading is forgiving with the wrapping (code fences, text around the JSON, trailing commas, typographic quotes, a missing envelope, Spanish names for levels and parts of speech) and strict with the content. A plain list, `english = español` per line, is also accepted. Text that is cut off or is not JSON is reported with what to do; it is never repaired by guessing.
- Exercises pass through `inspectExercise`, the same rules the API applies to generated ones. Invalid items are listed with their reason and do not block the rest.
- Nothing is stored before the preview is confirmed. The plan is pure (`planImport`): topics are reused by slug, concepts by label inside the topic, entries by their English text; a meaning or exercise the learner already has is only linked to the topic. It becomes one local write, synced like any other edit, and it can be undone with tombstones.
- A new concept gets as `targetWords` the words imported for it, and as `targetExercises` the exercises imported for it, with a minimum of 3; existing concepts keep their targets.
- Imported rows use the existing `source` values (`ai` for the JSON format, `manual` for a plain list), so older cached clients accept them.
- Imported text is untrusted: size and counts are limited, it is only ever rendered as text, and its keys are never used to index objects.

## Content queue

The learner orders content for later (`/api/queue`); the server prepares it in the background, even with the app closed.

- An order is `{ id, topic: { id } | { name }, kinds, difficulties, amount, instructions }`. The client makes the `id`, so sending it again returns the stored order instead of a second one.
- It becomes tasks: a syllabus first when the topic has none, then one per kind and difficulty, words before lessons before variations, each from easy to hard. A level without syllabus targets is `skipped` with a note.
- `amount: "batch"` asks once for 10 items; `"cover"` repeats until the level is covered, at most 4 rounds per task.
- Orders and tasks live in their own tables, outside `rows` and sync. What a task generates is stored by the same use cases as `/api/ai/generate` and `/api/ai/topics/resolve`, so it reaches clients through `/api/sync`. `instructions` reach the model as a `preference` in the data block, never as instructions.
- One in-process worker runs one task at a time. A task left `running` by a stopped server is queued again at start.
- `ai_unavailable` and `ai_rate_limited` retry by themselves after 15 s, 1 min and 4 min; then, and for any other error, the task is `failed` until the learner retries it. A failed syllabus, a missing key or a rejected key hold the rest of the order; tasks that failed for the key are queued again when the settings change. Other failures do not stop the next tasks, and finished tasks keep what they stored.
- Cancelling an order cancels its queued tasks; the running one finishes. Only orders without pending tasks can be deleted.
- **Measured waits**: every answered AI call records its duration per model and action (`ai_timings`, last 50 calls plus a total count). `GET /api/queue/timings` gives the median and p90 for the model each action uses now, and whether it is free (`:free`, or both prices 0). Pending tasks carry `estimatedMs`, the median of one round.

### In the web app

- **Preparar** (`#/preparar?tema=`) is the only way to ask for generated content; the topic view only shows and practises. The wait before sending adds the median of each planned task from `/timings`; without measurements, a free model says it may take several minutes.
- **Outbox**: every new order is first written to the Dexie table `outbox` (outside sync and outside the sync transaction), then sent with its client id. It is removed only after a 200 or 201. `validation` and `not_found` keep it with the reason until the learner removes it; any other failure keeps it for the next round. Rounds are serialized, and the topic rows are synced before sending.
- **Polling**: `/orders` every 4 s while an order is pending and the page is visible; otherwise 15 s, then up to 5 min; never while hidden or offline. When a task finishes the app syncs, so the content is there before the notice offers «Ver». The last list is cached in `localStorage` so an order that ended while the app was closed is noticed on the next open.
- **Attention**: the Temas badge counts orders on the device, pending, or ended and not seen (seen ids in `localStorage`, per device). Ending is told once, by a notice with «Ver» and a line on Inicio; the app never navigates by itself.
- Running tasks show their elapsed time against `estimatedMs`, and «Está tardando más de lo normal» after twice the estimate.

## AI settings

The learner sets the OpenRouter key and the models in the app; the environment only provides initial values.

- Settings live in their own server table, per user, and never travel through `/api/sync`, so no client keeps a copy of the key. The API returns only its last four characters.
- A key is checked with OpenRouter's `GET /key` before it replaces the previous one. Deleting the app key falls back to the environment key, if any.
- Changes apply to the next request without a restart; a request in progress finishes with the settings it started with.
- Each action (`enrich`, `topics`, `words`, `lesson`, `variations`, `explain`) uses its own model or follows the default. Embeddings use one model for everything, because vectors from different models cannot be compared; changing it rebuilds the index.
- The key is stored unencrypted: an encryption key kept on the same disk would not protect it. The database file is readable only by its owner.

## Security

No login yet, so the API binds to loopback by default. The key never leaves the server.
