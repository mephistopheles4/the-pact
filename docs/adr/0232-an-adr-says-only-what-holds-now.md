# An ADR says only what holds now

A decision that changes in part is edited in place. One that is replaced is deleted once a newer page holds what is still true of it, and gets a row in [the index's Deleted list](README.md#deleted). PACT-156 and PACT-401. The rule is [When a decision changes](../agents/work-records.md#when-a-decision-changes).

This drops the old habit of adding a "Superseded" or "Amended by" line to a page and leaving the rest as it was.

## Why

- **The pages piled up.** On 2 December, 50 of 168 ADRs carried such a line. Three weeks later, with no rule in force, 84 of 216 did. What holds today was spread over several pages, and some replaced pages carried no line at all.
- **Agents read what they find.** A person sees "superseded" and moves on. An agent or a search tool can be handed the old page first, or only part of it. [A study of coding agents](https://arxiv.org/abs/2611.09802) found that they follow stale instruction files when those bear on the task, sometimes even when the correct information is elsewhere. It did not test ADRs.
- **Git already keeps the history.** The index holds the command that brings a page back.

## The check

`gates/tests/adr.test.mjs` fails when an ADR carries such a line, when a relative link leads to an ADR that isn't there, when a number is used twice, and when a number has neither a file nor a row in the Deleted list. Each failure names the rule. Pages that still carry an old line sit on its `TO_REWRITE` list. A rewritten page must leave the list; that none is added is held by whoever reviews a change to the test.

The test can't tell whether a page is true, only whether someone marked it instead of editing it, and it knows only a few words for that. It finds a deleted page by the gap in the numbers, so it misses one deleted from the end of the list.

## What was weighed

- **Keeping each old page, marked as superseded,** as Michael Nygard's [original description of ADRs](https://www.cognitect.com/blog/2011/11/15/documenting-architecture-decisions) does. Not taken: it is what this folder did, and old pages still came up as if current.
- **An archive folder.** Not taken: a search of the whole repo still finds it, and git restores a deleted page just as easily.
- **Always writing a new ADR, even for a small change.** Not taken: most changes here are partial, so it would add a page for each one.
- **The rule alone, with no check.** Not taken: the marks kept coming.

## What it costs

- The old wording is in git. The page keeps only a dated line on each change.
- Deleting a page can lose a reason or an accepted risk that still holds. So that is moved first, and someone who didn't write the change compares the old page with its new home.

## How this was decided

- **2026-12-02.** PACT-156. The owner chose deleting over an archive folder, by voice in the session's chat. The pull request was closed unmerged.
- **2026-12-23.** The owner had the cleanup done after all, with a list kept of what was deleted. The check, and which pages go, were the lead's picks.
