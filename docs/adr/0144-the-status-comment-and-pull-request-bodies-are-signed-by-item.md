# The status comment and pull request bodies are signed by item, not by session

Two kinds of post are signed with a label that names their item, so any session can edit them through the poster (#503). A status comment is signed `status-<n>`, n the number of the issue or pull request it sits on. A pull request body is signed `pr-<n>`, n the issue it works on. This repo's items are on Linear, so its labels carry the key: `pr-<KEY>-<n>` ([issue tracker](../agents/issue-tracker.md#linear)). [`pact/posting.md`](../../pact/posting.md) has both rules.

A body already posted unsigned can't be edited through the poster. When one of the owner's pinned apps posted it, the session adds only the signature line through `gh app-auth exec`, then makes the fix through the poster ([ADR 0244](0244-any-of-the-owners-apps-edits-what-another-posted.md)).

## Why

- **The status comment exists to show the current state** (#412), so whichever session ran the latest round rebuilds it. The round comments stay the record, and nothing reads the status comment back.
- **One shared label for pull request bodies.** PR 502's body carried no `Signed:` line, so the lead couldn't fix its count. Signing alone isn't enough: an edit must pass the item's exact label (`edit/unsigned`), so a body signed with the opening session's label would still block another session. A pull request's own number doesn't exist before it is created, and the poster can't add a signature afterwards, so n is the issue's number. With no issue, the session's own label (lead pick, decision 179).
- **The fix is scanned.** Only the signature line goes on outside the poster. A fix never goes in a squash message, which would be permanent history no scan reads (decision 180).

## Accepted

- **Stale read.** A status body can be built from a read older than another session's edit. A post that gives `read_at` is refused when the item changed since; without it, the last writer wins. The residual is a stale summary, with the round comments still the record (decision 180).
- **Sibling pull requests.** Every pull request on one issue carries `pr-<n>`, so a wrong `pr` number among them passes `edit/unsigned`. This falls under the accepted "Who counts as you" case: the edit checks catch only accidents, and GitHub's edit history shows the change.

## What was weighed

- **An exemption for any label, or a status marker in the body.** Not taken: the narrowest form that meets the ask is one exact label.
- **A poster surface that signs an unsigned pull request body.** Not taken: the shared `pr-<n>` label makes it unneeded, and it would bypass `edit/unsigned`.

## How this was decided

- **2026-11-08.** #503: the two labels, and a status comment that kept only its newest `Edited:` line. The owner said yes (decision 180, relayed by the lead, in the owner's words "Yes, take picks").
- **2026-12-24.** PACT-409: the page keeps the two labels. The poster writes no `Edited:` line and has no record or leak check on an edit any more ([ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)). The file is renamed to match.
- **2026-12-26.** PACT-493: the session puts a missing signature line on itself, where the owner typed the fix before ([ADR 0244](0244-any-of-the-owners-apps-edits-what-another-posted.md)).
