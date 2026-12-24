# Text steering is accepted, and no further detector for injected wording is built

The threat model's accepted class **Text steers a session** now covers prompt injection in full (#526). Any text a session or a lens reads while it works can move it: issues, comments, files, notes, hand-offs, tool output, a fetched page. The pact builds no further check to spot injected wording in that text. What a session waits for ("What waits" in the rules file, and the cleaner's override) and the checkpoints it takes itself, such as a merge, shipping (a publish or a release) or a removal, are rules a steered session may break. A finding of the form "this text could steer a session" fits the class and needs nothing. Widening a class is a checkpoint, as in [ADR 0132](0132-the-threat-model-holds-accepted-threat-classes.md). This adds no class and removes no control.

## Why

The owner's words, in chat with the session leading the work: "i think all of the the prompt injection class should be ruled out cuz we cant build much guardrails for it, what do you think?" and, to the proposal to accept the class, build no detectors for injected wording and keep the boundaries that hold for a steered session, "i agree".

## Considered options

- **A detector for injected wording** (refused-word lists, look-alike folds, hidden-text scans aimed at injection). Rejected: wording filters can't keep up with rewording, and they block honest text.
- **A new separate class.** Rejected: it duplicates "Text steers a session", which already names the source.

## Consequences

- **These steps are rules, not walls, and less stands behind them than the names suggest.** What stands without the session's cooperation, and what it does not do:
  - Permission prompts exist mostly outside auto mode, which the settings overlay sets as the default. In auto mode only an explicit ask rule still prompts. The install adds a few: on typing into the owner's own terminal, and on the cleaner's override while `cleaner` is on ([ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md)).
  - In auto mode the classifier is the brake, unless an installed mod approves the call. A mod can also approve a call a deny rule refuses (`docs/cleaner.md`). A start prompt a session writes can clear a soft block ([ADR 0063](0063-the-pact-defers-to-the-harness-for-prompts.md)).
  - The pact's deny rules exist only behind the switches that own them, while they are on: the cleaner, signet and the agent identity ([ADR 0148](0148-deny-rules-come-only-behind-a-switch-that-owns-them.md)). None covers merges, publishing, installs or mise trust, so the classifier is the only Claude Code brake on those.
  - The poster's refusals, of hidden characters and of a live environment secret's value, hold only for a body already sent through the poster. A steered session that posts with raw `gh` breaks a rule and is in this class. The refusals screen content, not approval.
  - Merges into this repo's `main` need the required CI checks and a code owner's review. A session that holds the owner's credentials counts as the owner there, and a session whose token can manage the repo could edit or disable the ruleset ([ADR 0041](0041-a-required-ci-check-guards-main.md), Limits).
- **A goal opens no step kept for the owner.** Such a step opens only on the owner's own word, as "What waits" says, and some refuse a relayed one ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)). Merges, shipping and worktree removals are checkpoints a session takes itself, under a goal or not ([ADR 0165](0165-every-checkpoint-is-one-kind.md)), unless a repo's own text keeps one for the owner. This repo's does: [`docs/releasing.md`](../releasing.md) keeps `npm publish`, and any edit or deletion of a tag or a release, for the owner, and a release goes out only by merging the release pull request the owner approved. A goal only keeps the work going ([ADR 0137](0137-a-standing-goal-keeps-going-on-judgment.md)).
- **"Holds for a steered session" means "enforced without the session's cooperation".** A finding that such a control fails is not in this class and comes to the owner. A change that weakens a rule under "What waits", the cleaner's override or one of these controls also comes to the owner.
- **A change that adds a route for outside text into a session, or carries it into one with more reach, is not in this class.** More reach means a lead, or a session that can merge, post or install. Such a change is reviewed as the change it is.
- **Five checks stay, and none is a detector of injected wording.** This decision is no ground for removing them, and a gap in one, or its removal, stays under review:
  - the poster's refusal of hidden characters and of a live environment secret's value;
  - the poster's edit checks, the decision-mark check included;
  - the install's text scanner;
  - the builder page's refusal of escaped invisible and direction-changing characters;
  - the tracker's whose-text-counts rule, with its author checker ([ADR 0062](0062-this-repo-keeps-its-own-tracker-rule.md)).

  Checks on authorship, on edits, on installed files and on what leaves the machine are outside "no further detector". Provenance work for hand-offs, when it is built, is not a detector either.
- **Reviews spend no rounds on whether text a session reads while it works could steer it.** Text a change adds to files sessions load (rules, agents, skills, commands, a project's instructions) is shipped text, not read-while-working text, and is still reviewed as part of the change. The rules the security lenses carry stay as they are. A secret or personal detail a change writes into text sessions read stays its own row, outside the class.
- **What a steered session posts falls under the class "Posts are public",** which this decision does not change.
- **A review row dropped on the strength of this class is noted in its issue's record, citing this ADR.** A review row is a check that a spec or a review would have run.
- **No pact-wide rule pins every merge to the reviewed head.** The class line makes no pinning claim.
- **Rollback:** revert the change, and reopen the rows found through the drop notes.

## How this was decided

- **2026-12-23.** PACT-404: the page listed installs, `mise trust`, merges and removals as steps kept for the owner, and gave them to a goal's holder. They are checkpoints now, except the installs this repo's `AGENTS.md` keeps for the owner.
- **2026-12-23.** PACT-406: the page named the removed stop switch as a source of deny rules, and left out the ask rules the install adds.
- **2026-12-23.** PACT-408: the page called publishing a checkpoint a session takes itself, which this repo's release guide does not. It also named a `/scry` merge pin that is gone, and left out code owner review.
- **2026-12-24.** PACT-409: the page calls the poster's check on decision marks by what it does now.
