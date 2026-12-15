# vocabulary-mvp

**Objective**: local-first English vocabulary and lesson trainer (Spanish speaker), usable offline, with optional AI through OpenRouter.
**Why**: accumulate words/phrases, practise them with studied algorithms, learn from mistakes.
**Constraints**: single local user, no login (keep `user_id` server-side for later); no React; Bun monorepo; works without API key and without network; UI copy in Spanish; images deferred.
**Authorized scope**: everything in this repository. Parallel agents explicitly requested by the user; each owns a disjoint directory.
**Delivery**: `exception-ok` (greenfield repository, no remote, no PR possible yet). Commits are per work unit on `feature/vocabulary-mvp`.
**RDD**: off (global), so ordinary checks apply.

## Tasks
- [x] T1 Foundation: workspace, contracts, ports, architecture doc (inline; parent owns the contracts)
- [ ] T2 Engine: grading, FSRS, BKT mastery, coverage, lesson builder (delegated, test-first)
- [ ] T3 API core: SQLite schema, sync, graph, vectors, static hosting (delegated, test-first)
- [ ] T4 AI: OpenRouter client, enrich, syllabus, generate, explain (delegated, test-first)
- [ ] T5 Web: Svelte local-first client, PWA, Capacitor config (delegated)
- [ ] T6 Integration: full checks, real-browser E2E including offline, README (parent + fresh verifier)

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
