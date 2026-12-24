# The hand-off keeps the skills invoked

## Decision

- **The owner's skills sit with the Standing yeses.** First under the `## Standing yeses` heading ([ADR 0193](0193-the-hand-off-keeps-the-owners-standing-yeses-first.md)), ahead of the yeses, a `### Skills the owner invoked` list holds each skill the owner typed or asked for in the work, with when and what it was for. It is kept and left as the yeses are, and comes back first with them, so a cut at 8 KB reaches it last.
- **The agent's skills are a short second section.** `## Skills the agent invoked` names each skill the session invoked on its own, names only, on one line. A rewrite keeps it and adds new names. After compaction the hook puts it back right after the Standing yeses, or first when there are none, from wherever it sits, under a line that says what it holds. In Claude Code, PreCompact tells the summary to leave both lists to the file. The hook only reads the file.
- **Two places, not one section.** The owner asked for two categories: the skills the owner invoked, which matter more to remember, and the skills the agent invoked, which give the session context on where everything came from. The owner's skills are the owner's calls, so they go where the owner's yeses come back word for word. The agent's list stays names only, so it does not crowd the 8 KB.

When an entry leaves is in [ADR 0196](0196-the-hand-off-holds-only-what-is-live.md). [ADR 0219](0219-8-kb-is-the-hand-offs-only-cap.md) sets the 8 KB and the line saying the skills named are not loaded.

## Why

The owner asked by voice, relayed by the lead, for an official section in the hand-off so that every session remembers after compaction what skills it ran. A loaded skill's instructions sit in context, and compaction can drop both those instructions and the fact that the skill was in use. With the skills named in the parts the hook lifts, a session can see after compaction which skills were in play and whose call each was, and load one again where it still fits.

## What it costs

- Both lists take room in the 8 KB, so less is left for state.
- Both are the session's own text, like the Standing yeses. A session steered by text in scope could list a skill as the owner's that the owner never invoked. Each owner entry names when it was invoked, so it can be checked against the transcript. This sits within "Text steers a session" in the threat model.
- The 8 KB counts the text of the parts but not the hook's own lines, the separators or the cut mark, so the context can run several hundred bytes over.

## How this was decided

- **2026-12-07.** PACT-241 added both lists.
- **2026-12-23.** PACT-408: the page takes in what later pages changed: when an entry leaves (0196) and the end of the 3 KB and 512-byte caps (0219).
