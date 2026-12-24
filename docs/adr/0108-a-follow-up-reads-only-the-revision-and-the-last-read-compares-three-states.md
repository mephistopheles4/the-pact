# A follow-up gets the last round's diff and its own findings

A lens's follow-up round gets what a first round gets, and also the diff since the last round and the findings the lens raised then. It is dispatched fresh and alone. The rule lives in `pact/review.md`, under "Running a lens"; [ADR 0090](0090-lens-findings-carry-their-state-against-the-base.md) has the state words it reports with.

No rule narrows what a follow-up reads, and none asks for a last full read before the owner accepts the work. This decision once set both: a follow-up on a diff read only the revision, and a closing read compared the base, the approved spec and the head.

## Why

- **The diff points a follow-up at what changed.** On one day of brigade work, 100 first rounds averaged about 80k tokens and 57 follow-ups about 78k, because each follow-up re-read the whole change with nothing to say what was new.
- **Its own findings, and no other lens's,** so it can say which still hold and stays independent.

## How this was decided

- **2026-10-24.** #389, spec revision 6, on the owner's answers relayed by the lead: the scoped follow-up and the closing read.
- **2026-12-24.** PACT-409: the page says what holds. The scope rules and the closing read went with the shorter review procedure, whose text the owner approved on [#464](https://github.com/mephistopheles4/the-pact/issues/464) (T2, `63235ce8`, 2026-11-02). T2's comment there names both as gone. And the push hold they served went with [ADR 0134](0134-records-are-written-only-when-due-and-the-push-hold-goes.md).
