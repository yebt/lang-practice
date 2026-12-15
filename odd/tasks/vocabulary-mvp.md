# vocabulary-mvp

**Objective**: local-first English vocabulary and lesson trainer (Spanish speaker), usable offline, with optional AI through OpenRouter.
**Why**: accumulate words/phrases, practise them with studied algorithms, learn from mistakes.
**Constraints**: single local user, no login (keep `user_id` server-side for later); no React; Bun monorepo; works without API key and without network; UI copy in Spanish; images deferred.
**Authorized scope**: everything in this repository. Parallel agents explicitly requested by the user; each owns a disjoint directory.
**Delivery**: `exception-ok` (greenfield repository, no remote, no PR possible yet). Commits are per work unit on `feature/vocabulary-mvp`.
**RDD**: off (global), so ordinary checks apply.

## Tasks
- [x] T1 Foundation: workspace, contracts, ports, architecture doc (inline; parent owns the contracts)
- [x] T2 Engine: grading, FSRS, BKT mastery, coverage, lesson builder (delegated, test-first)
- [x] T3 API core: SQLite schema, sync, graph, vectors, static hosting (delegated, test-first)
- [x] T4 AI: OpenRouter client, enrich, syllabus, generate, explain (delegated, test-first)
- [x] T5 Web: Svelte local-first client, PWA, Capacitor config (delegated)
- [x] T6 Integration: full checks, real-browser E2E including offline, README (parent + fresh verifier)

## Acceptance
1. Add `call` manually with noun and verb senses; prompts state the part of speech only when ambiguous.
2. A wrong answer immediately shows the expected answer, and is listed under mistakes.
3. Adding and practising work offline; changes sync when the API returns.
4. Without a key, AI actions are disabled with a reason and everything else works.
5. Topic request reports coverage per difficulty and preselects the first uncovered one.
6. An explanation can be requested right after the failure or from the mistakes page.

## Checks
`bun test`, `bun run typecheck`, `bun run build`, browser E2E.

## Progress and evidence
- T1: 8fa214e. Contracts typecheck passes; sqlite-vec, FSRS 6, Hono 5 and Zod 4 probed together on Bun 1.4.5.
- T2: 98473fc (delegated). `bun test packages/engine` 120 pass; typecheck clean. Uses FSRS-7 model directly. Open: buildQuestion 50-100 ms at 5k senses (index rebuild per call), review in T6.
- T3: delegated; `bun test apps/api/test/core` 81 pass; typecheck clean; real server smoke passed. Commit waits for T4 because app wiring imports src/ai. ALLOWED_ORIGINS must be documented in README: a permission rule denies edits to the env template.
- T3+T4 commit: e83e097. `bun test apps/api` passes; typecheck clean. AI verified only with a fake fetch; no real OpenRouter call. Reopened in T6: known words skipped by generation must be linked to the topic, otherwise coverage never completes.
- T4 follow-up: 2ab7d11. Known content is linked to the requested topic; `bun test apps/api` 174 pass.
- T5: cbc8627 (delegated). Web tests 42 pass, svelte-check clean, build ok, browser-checked offline and with the real API; AI screens only with mocks.
- T6 (part): 03c810c. Independent E2E (real web, API and AI module; faked OpenRouter) passed items a-i after 4 fixes. Open: lesson start reads the local database twice; no accept action on mistakes the AI deems valid; full-sentence answers joined with a comma.
- T6 closed: 5b9e508. bun test 429 pass; typecheck, build, format and full E2E clean with a faked OpenRouter. Pending: real OpenRouter, physical phones, other browsers, native Capacitor projects.
