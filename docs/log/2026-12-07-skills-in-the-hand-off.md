# 2026-12-07: the hand-off keeps the skills invoked (`PACT-241`)

The owner asked by voice, relayed by the head-chef lead, for an official section in the hand-off so that every session remembers after compaction what skills it ran. The owner named two categories: the skills the owner invoked first, and the skills the agent invoked second (ADR 0195).

- **The nudge** (`pact/hooks/compact-handoff.mjs`) puts `### Skills the owner invoked` first under the `## Standing yeses` heading, ahead of the yeses, kept and left as the yeses are, so the 3 KB cut never reaches it first. It names the file's second section, `## Skills the agent invoked`: names only, on one line, and a name leaves only when the work it served has merged.
- **After compaction** the owner's skills come back first with the yeses. The agent's section comes back next, or first with no yeses, from wherever it sits, within 512 bytes, and the rest of the file fills what is left of the 8 KB. A file with neither comes back as before.
- **PreCompact** tells the summary to leave both lists to the file.
- **Docs.** `docs/install.md` ("What the hook does") and the field check in `docs/agents/install.md` name both lists.
- **Review.** The first Test round, on the first shape (one `## Skills` section), ran the QA pair and the standards pair. The lead then relayed where the owner wants the owner's skills, and the shape changed to this one. The second round ran the QA pair alone. Its one medium, the owner's list sitting at the end of the yeses where the 3 KB cut drops it first, was settled by the lead's pick: the list goes first under the heading.

## Record

- Issue: `PACT-241`. The plan, the change of shape and each Test round are comments on it.
