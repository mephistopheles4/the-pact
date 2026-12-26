# The poster edits signed posts

The poster has four edit surfaces, `issue-edit`, `pull-request-edit`, `issue-comment-edit` and `review-thread-reply-edit`, so a session that must fix its own post doesn't reach for plain `gh`, which skips the scan and the read-back (#413). An edit is one JSON post like any other ([ADR 0152](0152-the-poster-takes-a-strict-json-post-with-quote-and-intent.md)). It replaces only the body, with one `PATCH`, and adds no line about the change: GitHub's edit history shows what changed.

## What it refuses

Before it sends, the poster reads the item, and refuses an edit when:

- neither the login nor, with an app pinned, another of the owner's pinned apps wrote the item (`edit/author`, [ADR 0244](0244-any-of-the-owners-apps-edits-what-another-posted.md)), or the item isn't where the post says (`edit/target`);
- the item and the new body don't each carry exactly one `Signed:` line for the post's signer (`edit/unsigned`);
- the item changed after the read the edit was drafted from, when the post gives that read's time (`edit/changed`);
- a body holds a decision mark: the words "owner decision", or a line that opens "Heard in chat by" (`edit/decision`);
- the owner's quoted words would change (`edit/ask`), or the read-back would move without the owner's decision behind it (`edit/status`, `edit/confirm`).

The author, target and signature checks are the edit's controls. The decision check is a best-effort backstop: it reads the source text and folds no markup, so a disguised mark passes ([ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)). [The poster's page](../poster.md#edits) has the detail.

## Why

- **The edit keeps counting.** In this repo the owner's account's text counts only when that account made its last edit (ADR 0062), and the poster edits as that account. So the decision mark must never move. Everything else a session signed stays editable, with GitHub's history as the control: a widening the owner accepted on 2026-10-25, relayed by the lead. A repo's own rule that a text is never edited still holds over this, such as a probe's record ([evals](../../evals/README.md#probes)).
- **No bare-label signature.** A bare label line would let a session claim the last word of an owner-typed comment, such as a one-letter pick, as its signature. Only a prefixed form counts, outside fences and quotes.

## What was weighed

- **Refusing edits to spec revisions too** (S10 q2 (b) on #413). Not taken: the owner accepted the widening instead.
- **Only the newest comment on its item** (q5 (b)). Not taken: fixing an older comment would send a session back to plain `gh`.
- **Checking the edit history after the `PATCH`** (q6 (b)), to catch a change between the read and the write. Not taken: both writers are the owner's account and the window is one round trip.

## How this was decided

- **2026-10-25.** #413, on the owner's word, relayed by the lead.
- **2026-12-24.** PACT-409: the page says what the poster refuses today. The reason, its `Edited:` line, and the checks for a review record and a leak in the old item went with ADR 0177. The file is renamed to match.
- **2026-12-26.** PACT-493: with an app pinned, the author check takes the owner's other pinned apps too ([ADR 0244](0244-any-of-the-owners-apps-edits-what-another-posted.md)).
