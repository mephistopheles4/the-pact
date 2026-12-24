# One model per session, split at phase boundaries

A session never switches model. At a phase boundary it puts its state and open questions in the work's record and proposes a fresh session, with no compaction first ([`pact/posting.md`](../../pact/posting.md)). Which model plans and which builds, in each harness, is in [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md).

Build and Test share a session ([ADR 0010](0010-build-in-the-main-session-with-process-tiers.md)): both run on the executor model.

## Why

- **Changing model loses the prompt cache; changing effort keeps it.** Claude Code's docs said so for Opus 5.5 and Sonnet 5.5. A model switch in the middle of a session makes the whole history be read again into a fresh cache.
- **A phase boundary is where the model can change.** In Antigravity planning and building run on different models. In Claude Code and Codex they run on one, and there the split still gives each phase a clean context.
- **The record carries the context, so compaction is not needed.** Compacting first would lose detail the next session can read from the record.
- **The effort is set at the start.** The session takes it as given, and never stops the work over it.
- **Not `opusplan`.** Claude Code's mode that switches model inside a session has the cache cost above.

## How this was decided

- **2026-09-30.** Written in mephistopheles4/the-pact#12's spec and built in #15, alongside ADR 0010. It is a separate decision because it rests on different evidence, the per-model cache.
- **2026-12-23.** PACT-408: the page still had Sonnet build standard and thorough work, and security builds run on Opus at high. Neither holds: ADR 0226 sets the models and efforts.
