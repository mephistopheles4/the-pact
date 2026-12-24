# The spec pair is executability-lens and unstated-lens

`good-enough-lens` is retired. The spec pair is `executability-lens` and `unstated-lens`, offered on a spec at the standard tier and above (#281, #302).

- **`executability-lens` holds the stop test.** Each open question in a spec is answered, deferred with a named trigger, or cheap to reverse. Deferring work that guards an outside boundary, or a label on the sensitive-work list once the sensitive route is taken, always fails, whatever its trigger or cost, and is a `high` finding.
- **The two lenses ask different questions,** as in every pact pair. So both reporting on one spec section means two different problems meet there, not that they disagree.
- **The old name is handled, not ignored.** The renderer keeps a fixed list of retired agents.
  - A configuration whose `agents` key names one is refused, and the message says to remove the key.
  - An edit block or a project's qualities list that names one draws a warning, and so does a live agent file with the name. The install goes ahead, and never deletes a file it didn't write ([ADR 0071](0071-an-agent-file-the-pact-did-not-write-is-yours.md)).
  - A builder file that carries the name loses it on load, with a note on the page. The file on disk is untouched until the person saves over it.

## Why

- **Cost limits and Enough carry the "less" side** ([ADR 0079](0079-a-cost-reaches-lenses-only-through-enough.md)): a finding that would go past a limit is routed by the limit, not by a lens that argues for less.
- **The lens found nothing real.** A pass over every Lens dispositions table in three repositories counted 47 findings from it: none a real defect, about two thirds polish and a third edge cases (labelled by a small model, so the shares are approximate).
- **One lens run less per spec review,** since `unstated-lens` already ran at Design.

## What was weighed

- **Keeping the lens and cutting its brief.** Not taken: the part worth keeping, the guard on security deferrals, moved with the stop test, and the rest duplicated Cost limits.
- **Refusing a block that names the old name.** Not taken: a block is prose, and refusing one for a word is the kind of text check [ADR 0069](0069-the-pact-is-vetted-like-a-skill.md) took out of the gate. The `agents` key is structured, so it still refuses.
- **Adding the lens file to the install's list of files to delete.** Not taken: a first install with no record must not delete a file it didn't write.

## How this was decided

- **2026-10-17.** Built on #302, from #281.
- **2026-10-24.** `unstated-lens`, which had also been offered alone at Test, is offered in the spec pair only ([ADR 0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md)).
- **2026-12-23.** PACT-405 rewrote the page to say what holds.
