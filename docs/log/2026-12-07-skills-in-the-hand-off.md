# 2026-12-07: the hand-off keeps the skills invoked (`PACT-241`)

The owner asked by voice, through the head-chef lead, for an official skills section in the hand-off, kept through compaction, listing the skills the owner invoked first and the skills the agent invoked second (ADR 0194).

- **The nudge** (`pact/hooks/compact-handoff.mjs`) names the file's second section, `## Skills`: `### Invoked by the owner`, then `### Invoked by the agent`, each entry with when and what for. A rewrite keeps both lists; an entry leaves only when the work it served has merged.
- **After compaction** the hook puts the section back after the Standing yeses, or first when there are none, from wherever it sits, within 1.5 KB; the rest of the file fills what is left of the 8 KB. A file with neither section comes back as before.
- **PreCompact** tells the summary to leave the Skills to the file.
- **Docs.** `install.md` ("What the hook does") and the field check in `docs/agents/install.md`.

## Record

- Issue: `PACT-241`. The plan, the claims and the Test record are on it.
