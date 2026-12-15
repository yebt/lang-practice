# faster-generation

**Objective**: shorter waits when generating, and answers that are easier to review while typing.
**User request (2026-12-15)**: generating takes too long on the phone; the answer box should grow like a textarea up to a limit. Push to `main` when done (Dokploy deploys from it).
**Branch**: `feature/faster-generation`, fast-forwarded into `main`. Delivery `exception-ok`. RDD off.

## Tasks
- [x] F1 API: low reasoning effort when the model allows it, smaller parallel requests, one timing log line per AI call (delegated)
- [x] F2 Web: growing answer box; generation shows the elapsed time and that the learner may keep using the app (delegated)
- [x] F3 Coverage: a level without content to learn is not shown as covered (delegated; seen in the user's screenshot)

## Acceptance
1. A model that reasons by default is asked for the least reasoning it accepts; a model without that option gets no parameter; a failed model list never blocks generation.
2. Ten exercises are requested in parallel halves; one failed half does not lose the other.
3. Logs carry action, model, duration and token counts, never the key or the learner's text.
4. Enter still submits the answer; the box grows up to a limit and then scrolls.
5. Easy 0 %, medium 0 % and no hard concepts: hard does not say "Cubierto".

## Cause found
The public model list (2026-12-15) shows reasoning on by default, for example medium in `anthropic/claude-haiku-5.5` and max in several `:free` models; the app sends no `reasoning` setting.

## Progress and evidence
- F1-F3: befa584 (delegated). RED observed (58 failing tests first). `bun test` 514 pass, typecheck, format and build clean (re-run by the parent). Browser script and full E2E passed with a faked OpenRouter. Fake at 1 s per item: 10 exercises 12.0 s before, 6.0 s after.
- Parent correction: a model whose reasoning is off by default gets no `reasoning` parameter, so it is not turned on (RED, then GREEN).
- Not tested: a real model, real phones and keyboards.
