# An edit says which read it came from

PACT-5. A session drafts an edit from its own read of an item, and the poster replaced the whole body, so a change made while the session drafted was undone. A personal detail the owner had removed in the browser could come back on the page.

- **`read_at`, one optional field on the four edits.** It holds the item's `updated_at` from the read the edit was drafted from. The poster compares it with the `updated_at` its own read gives, and refuses `edit/changed` with nothing sent when they differ. An answer with no `updated_at` ends `unavailable`, also with nothing sent.
- **Left out, nothing is compared.** Sessions already running hold an older `posting.md` and don't know the field, so requiring it would refuse their edits. `posting.md` now tells a session to give it.
- **On an issue or a pull request, the time also moves with a comment, a label or a push.** Such an edit is refused though the body is the same, and the session reads again, keeps its draft and gives the new time.
- **Still open:** a change between the poster's own read and its write, and one in the same second as the session's read.
- **The checks still read the source text, not GitHub's rendered page.** PACT-115 had removed most of the checks with gaps, and the rendered page would add more code than it removes. `docs/poster.md` names the gaps left.

## Record

- PACT-5: the owner's decision, the Test rounds, and the plan that weighed reading the rendered page.
