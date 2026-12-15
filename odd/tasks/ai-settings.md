# ai-settings

**Objective**: configure the OpenRouter API key and models from the app's settings.
**User request**: set the API key, search models, add them as options, and pick a model per system action.
**Branch**: `feature/ai-settings`, in its own worktree because the MVP verifier is editing the main one. Merges into `feature/vocabulary-mvp`.
**Delivery**: `exception-ok` (no remote). RDD off.

## Tasks
- [x] S1 Contracts and architecture section (inline)
- [x] S2 API: settings store, key check, model search, live reconfiguration, model per action (delegated, test-first)
- [x] S3 Web: Ajustes screen (delegated)
- [x] S4 Merge with the MVP branch and browser E2E (parent)

## Acceptance
1. Saving a valid key enables AI without a restart; an invalid one is refused and the previous one is kept.
2. The key is never returned, logged or synced; only its last four characters are shown.
3. Models can be searched, added as options and removed; a model in use cannot leave a dangling selection.
4. Every action has a selector, defaulting to the general model, and the chosen model is the one sent to OpenRouter.
5. Offline, the screen says that it needs the server; practice is unaffected.

## Progress and evidence
- S2: 53e800c (delegated). `bun test apps/api` 235 pass; public catalogue and invalid key checked on the real server; a valid key only against a fake.
- S3: 969834f (delegated). Web tests 61 pass, svelte-check clean; browser scenarios passed with mocked settings responses.
- S4: merged; E2E with the real settings API passed (5b9e508). Pending: a valid real key.
