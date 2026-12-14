# The owner's words carry what they answered, and go last

PACT-279. Each issue, pull request, spec and decision opened with the owner's exact words and the session's read-back. Words such as "yes" or "3 and 4" meant nothing to a reader who never saw the chat, and the block stood before the part readers came for.

- `pact/tools/poster.mjs`: a passage takes an `offer`, the agent's exact words that the owner's words answer. It shows above them under its own label. The block moves below the post's own text, under `## Why this exists`, with only the signature after it. An offer that looks like a line the poster writes is refused, and so is a text whose open code fence would swallow the block.
- Posts already up stay editable. The poster finds the block in its old place or its new one, compares it in the form it has, and writes it back at the bottom.
- `no_block` leaves the block out of one new issue, pull request or spec, only when the owner asks for it.
- `pact/review.md` says when an offer is needed, the order and the labels, for posts a session writes itself too, as on Linear.

The quotes stay separate, with plain labels outside them, so quoted text can't make a label. A decision follows the same order, its mark still on the first line. The lead session approved the spec as its own pick, flagged to the owner.

**Rolling back:** revert the merge commit, then dry run and apply; on drift or the behind warning, stop and ask. An older poster doesn't find the block at the bottom: it refuses an edit that carries the owner's words, and an edit without them drops the block. GitHub's edit history keeps the text.

## Record

- PACT-279: the item, its spec document, the lead's approval comment and the Test record.
