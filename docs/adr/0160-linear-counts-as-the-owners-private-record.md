# Linear counts as the owner's private record

#579 (T3 of #574). Where it says `claude/tracker.md`, [0161](0161-the-tracker-rule-lives-in-the-repo-not-the-pact.md) moved the rule to the repo's tracker doc. Standard tier, the sensitive route declined by the owner. With 0161 it replaces ADR 0159, which called Linear a public record.

## Decision

Linear is the owner's private record, as `claude/tracker.md` and `review.md`'s Posting say, on the owner's words that Linear is a trusted private record, that they invite people in by hand, and that "everything on linear counts, no checks on linear". So Posting's "a record anyone but me can read counts as public" gains "except my Linear workspace, the one `~/.claude/tracker.md` pins", and an open security reason may sit on Linear under the private-record rules Posting already has: the line `Owner's call: security` with its why. Others' weaknesses, secrets and withheld items stay out, as of any record.

The threat model says one thing, without naming Linear: text on the owner's private issue tracker, in the workspace `claude/tracker.md` pins and in a local session, is inside the root of trust and doesn't cross, and a cloud session reads it as data. So whose-text-counts is named for pull request text; the private issue tracker's account joins the root of trust, and so do whoever and whatever the owner admits to that tracker, including an app or sync that writes into it; and the Posts are public class excepts that tracker.

## Note (PACT-44, 2026-11-22)

The private-note and "see chat" handling is gone from the pact, so "withheld items" is no longer a pact concept: every lens report posts in the record word for word, and an open security pick's line opens "Owner's call: security" and carries the why. The tracker guide's Linear line keeps "secrets and others' weaknesses stay out"; the rest of the decision stands.

## Why

Before, an open security reason sat only in chat, in `~/.claude/pact/private/` or in a record only the owner could read; Linear counted as public. The owner decided that a private workspace they control, by manual invite, is private enough, and that the pact's controls are about how the pact works, not how the owner sets up the tracker.

**Why a local session doesn't check who wrote a Linear text.** Linear is inside the owner's trust boundary, and the owner controls who is in it. Checking authors there would only recreate the checks the boundary removes, and the Linear connector that sessions read through shows too little about authors to make them sound.

## Consequences

- **This loosens a control.** Who can read an open security reason on Linear is the owner's choice, not the pact's, and a reason posted there stays readable after a revert.
- **This widens the root of trust.** Whoever controls the owner's private issue tracker account counts as the owner, as for the GitHub account, and so do whoever and whatever the owner admits to it. An app or sync the owner admits, for example one that copies GitHub issue text into the tracker, turns outside text into trusted text; the owner accepts that path and chooses what to admit.
- The pact still forbids a secret in any post.
- It takes effect in live sessions only on an install apply; until then they read Linear as public, the safe side.
- The threat model's class line "Posts are public" gains an exception, and its Text-into-a-session and Root-of-trust entries change: the owner confirms these at the merge, and no new class is added.
- **Rollback:** revert the merge, rerun `node builder/build.mjs`, `node builder/default-config.mjs` and `node cloud-sessions/gen.mjs`, and reinstall from the dry run after the four checks in [Roll back to an older version](../install.md#roll-back-to-an-older-version). Then show the owner the Linear items holding an `Owner's call: security` reason, to keep or delete.

## How this was decided

- **2026-12-24.** PACT-413: the owner chose to say that Linear is the private tracker and to say nothing about GitHub issues, so the line on them is gone.
- **2026-12-23.** PACT-402: why no author check runs moved here from ADR 0159, which is deleted.
