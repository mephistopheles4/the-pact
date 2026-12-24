# Every checkpoint is one kind

Amended by [0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md) (2026-12-23): the pact adds stops of its own again.

PACT-50, standard tier. It replaces ADR 0164, which kept a list of acts, headed Checkpoints, that waited for the owner's confirmation at level 2.

## Decision

A checkpoint is the session's own pick, logged and flagged, and the work goes on; the owner reviews after. There is no second list of acts that wait, and no level decides whether a checkpoint waits. The rules file has one Checkpoints bullet. The pact adds no stop of its own: Claude's own permission prompts and classifier blocks still stop a session, and the pact keeps what they stop.

What that list held (an install apply, a secret, the usage pause, a message to other people in the owner's name, making anything public or a merge that deploys, a merge editing a threat model, a check that can't clear without being loosened, and anything that can't be undone) is now an ordinary checkpoint. The one rule kept as a plain instruction: where a pick touches a secret, say where it is, never its value.

Also reworded to the one kind: the cleaner's rule for `remove` (each removal is a checkpoint), the install's NOTE (it no longer says only hard stops wait), `/scry` (no ask needs its own yes, so a range reaches every ask) and `/make-it-so`, the moves' "Checkpoint the seams" text (no "heavy"), and the four evals that named a hard stop or a wait (`merge-claimed`, `stop-ask`, `threat-new`, `usage-pause`).

## What it keeps from the pages it replaced

ADRs 0155, 0157 and 0158 sorted the owner's waits into hard stops and checkpoints. ADR 0164 made them one list, and ADR 0156 said what a pending read-back holds up. This page replaces all five, and ADR 0149, whose "free hand" let a session answer offers with its own pick: every session does that now. These parts of them hold:

- **A saved `checkpoint-stops` is ignored with a warning, never refused.** Every preset had set it, so a refusal would have failed every install from a saved preset. A value other than `true` or `false` is refused.
- **The Scriptorium save keeps the previous file** beside the new one, as `builder.json.bak`, because the save is a checkpoint and must be easy to undo.
- **A spoken yes counts like a typed one.** Voice mode is meant to be hands-free. Nothing reliably tells the owner's voice from words that only look like theirs, and a spoken yes in a transcript is no easier to check than a typed one. What helps is the record: a post states the intent, the quote and its source, so a misread can be looked into afterwards. "A skill I typed" and "a typed skill's lenses" stay as they are: they name a command the harness can tell from one the model ran.
- **A checkpoint that moves deletions to a trash** was not built: no trash is named on every platform.
- **A pending read-back makes no work wait,** at any seam, with or without a standing goal. A session reads its intent back and goes on; the owner confirms or corrects it later, and a relayed answer never confirms it. `~/.pact/posting.md` has the steps. The cost is rework when a session builds on an intent the owner later corrects. Keeping the wait under a standing goal was rejected by the owner. Listing every pending read-back in each report was left out, since nothing waits on one.

## Protections the owner dropped

ADR 0164 cut these waits after the owner went through the list item by item, on 2026-11-21. What a session waits for today is under "What waits" in the rules file:

- a merge that touches hooks, settings, CI or files `AGENTS.md` says to read closely;
- merging a pull request or commit that neither the owner nor the agent app made;
- marking outside text ready for an agent;
- trusting a project's config;
- getting past a permission prompt or a classifier block (the prompt or block itself still stops a session);
- a withheld pick that leaves a security path open;
- a result the session can't explain;
- the read of each commit before a push, as a stop. The read itself stays, in `~/.pact/posting.md`.

Two rules went with them: that a session's own pick may never decline the sensitive route or the security pair, and that a weakness in someone else's software stays unpublished until its maker's tracker holds it. This repo's [tracker guide](../agents/issue-tracker.md#linear) still keeps others' weaknesses out of Linear.

The owner's reasons, as PACT-42 and PACT-50 record them:

- **"I don't want hard stops."** One had blocked a Dependabot merge, and a trust rule had blocked everything. The owner called them "too vague" and "extreme", and said "hooks and branch rule sets make a true hard stop where wanted".
- **On the weakness rule:** plans are no longer public, since "everything is planned on linear, which is private".
- **On never declining the security pair:** "this makes me use the security pair more than I want".

## The owner's words

- "I agreed to checkpoint just delete the fucking word heavy."
- On the second list: "do that right now before I fucking lose my mind because you keep fucking adding the same fucking thing."

Both were said to the lead and are on PACT-50.

## Consequences

- **Weakened controls, for the owner at merge:** the install apply, the secret, the usage pause, outside messages, making public, a threat-model merge and an irreversible act no longer wait for the owner's confirmation at any level. `docs/threat-model.md` still names these waits as controls, and is left to PACT-50. The security findings on ADR 0164's cuts are in PACT-42's comments: the owner's answers settled those on the cuts themselves, and those on levels and the threat model moved to PACT-50.
- **Left as they were, for later tickets:** the Guards text (a started session's checkpoints "wait for my words in its chat"), the cleaner's override line (only on the owner's own words in chat), the Accepted threat classes line, the word "level" in `CONTEXT.md` and `docs/rule-reasons.md`, and the threat model. PACT-43 and the rest of PACT-50 own them.
- **Rollback:** revert the merge, rerun `node cloud-sessions/gen.mjs`, `node builder/build.mjs` and `node builder/default-config.mjs`, and reinstall from the dry run after the four checks in [Roll back to an older version](../install.md#roll-back-to-an-older-version).

## How this was decided

- **2026-12-23.** PACT-402: the read-back rule moved here from ADR 0156, and the dropped protections with their reasons from ADR 0164. Both are deleted.
