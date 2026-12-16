# ux-polish

**Objective**: apply the impeccable critique and audit (2026-12-16: UX 29/40, audit 17/20, detector clean) without changing the notebook identity.
**User request**: run impeccable and its refine commands to improve the UX; push to `main` when done.
**Branch**: `feature/ux-polish`. Delivery `exception-ok`. RDD off. Temas and TopicDetail findings go to the redesign in `odd/tasks/content-requests.md` (C3).

## Tasks
- [x] U1 harden: real offline state (listen for `offline`, start from `navigator.onLine`), one message for offline AI actions; header and bottom nav at 200 % text (delegated)
- [x] U2 mistakes: a retry inside the same lesson does not clear a mistake; only a later answer does. Summary, Inicio and Errores agree (delegated)
- [x] U3 clarify and polish: part-of-speech label on mistake cards; "Casi" marks the differing letters; one wording for an empty answer; plain "Explícame por qué" in lists; word type optional when adding (stored as "Otro"); select width; 44 px inline links; up to three unfinished lessons on Inicio (delegated)
- [x] U4 distill Ajustes: per-action models behind a disclosure (delegated)

## Decisions
- U2 is treated as a defect: the summary says "1 error para repasar" and Errores says there are none. Spaced repetition only counts recall after time has passed.

## Progress and evidence
- U1-U4: fd4ef62 (delegated). RED observed for the mistakes rule, optional word type and answer diff. `bun test` 567 pass, typecheck, format and build clean (re-run by the parent). Browser script 31/31 and full E2E passed; detector clean on changed files. Not tested: real phones, screen readers.
- Known limits: untyped words still show "otro" in the Vocabulario margin; nav labels shrink rather than wrap at 200 %.
