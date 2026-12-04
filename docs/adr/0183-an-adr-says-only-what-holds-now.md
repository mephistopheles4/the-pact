# An ADR says only what holds now

A decision that changes in part is edited in place, and one that is replaced is deleted once a new ADR takes its place (PACT-156). Before this, a change was recorded by adding a "Superseded in part" line to the old page, and replaced pages stayed. The rule is [When a decision changes](../agents/work-records.md#when-a-decision-changes).

## Why

- **The pages piled up.** In nine weeks the folder reached 169 ADRs. About 50 were replaced or changed by a later one, most of them in part, so what holds today was spread over several pages. Four replaced pages carried no line saying so.
- **Agents read what they find.** The usual practice keeps old ADRs, for a person who sees "superseded" and moves on. An agent or a search tool can be handed the old page first. [A study of coding agents](https://arxiv.org/abs/2611.09802) found that they follow stale instruction files when those bear on the task, sometimes even when the correct information is elsewhere. It did not test ADRs.
- **Git already keeps the history.** A deleted page or an older version is one command away.

## What was weighed

- **Keeping each old page, marked as superseded,** as Michael Nygard's [original description of ADRs](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) does. Not taken: it is what this folder did, and old pages still came up as if current.
- **An archive folder.** Not taken: a search of the whole repo still finds it, and git restores a deleted page just as easily.
- **Always writing a new ADR, even for a small change.** Not taken: most changes here are partial, so it would add a page for each one.

## What it costs

- The old wording is in git. The page keeps only a dated line on each change.
- A cited number may have no file. The index says how to find it.
- Deleting a page can lose a reason or an accepted risk that still holds, so the rule has that moved first.

## How this was decided

- **2026-12-02.** PACT-156, Standard tier. The owner chose deleting over an archive folder, by voice in the session's chat. Fourteen fully replaced ADRs went with this change. The ones replaced in part are rewritten in later ones, and so are 0155, 0157 and 0158: they are marked as reversed by 0164, but parts of them still hold.
