# Only the session that heard the owner marks a decision "from chat"

This covers whose words count as the owner's in this repo's GitHub record. How a session treats a message from its lead or from another session is [ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)'s.

- **The mark.** Only the session that heard the owner in chat posts "Owner decision, from chat". A decision in the prompt that started a session is not from chat, whoever wrote it. An owner who wants it on the record says it again in that session's chat. The poster renders the mark only when every quoted passage's source is that chat, and marks other words as relayed ([ADR 0152](0152-the-poster-takes-a-strict-json-post-with-quote-and-intent.md)).
- **Outsiders' code.** The OK to run it is typed by the owner in the session that runs it. An OK in a start prompt, or one another session wrote anywhere, never counts.
- **Old "by checked relay" records are history.** They don't count as the owner's decision. An open item that rests on one needs the owner's word again.

The first two rules are in the [tracker guide](../agents/issue-tracker.md#whose-text-counts). While an agent app is pinned, [agent apps](../agents/agent-apps.md) changes who counts, and comments the app writes carry no such mark. In a local session everything on Linear counts, with no mark to check.

## Why

- **A session can't see who wrote its start prompt,** so the rule goes by where a decision sits, not by its author. It costs a lead nothing: it stops the record calling a lead's word the owner's, not the session acting on it.
- **Claude Code can't judge which pull request is outsiders' code,** so that OK is this repo's own question.
- **Honouring old relay marks would let a session add one.** Sessions could post as the owner, so an edit to an old comment would pass the last-edit check.

## Considered and rejected

- **Branch protection that requires an approving review on `main`.** GitHub doesn't let an author approve their own pull request, so when every session posted as the owner it would have blocked every merge, or let every session through on the owner's bypass. The merge is not a human checkpoint here.

## How this was decided

- **2026-10-10.** Decided in mephistopheles4/the-pact#220, every decision from chat, and built in #223. It removed the "checked relay", by which a lead's coded message counted as the owner's decision.
- **2026-12-23.** PACT-404: the page and its file name said the pact is silent on messages between sessions, which ADR 0225 ended. What Claude Code covers there moved to ADR 0225.
