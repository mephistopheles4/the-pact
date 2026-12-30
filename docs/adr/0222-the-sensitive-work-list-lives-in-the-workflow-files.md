# The sensitive-work list lives in the workflow files

PACT-374. Amends [0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md) and "The sensitive labels are data" in [0066](0066-the-workflow-part-and-the-parts-scriptorium-builds.md).

## Decision

The sensitive-work section and the line on a project's labels leave [`pact/rules.md`](../../pact/rules.md). Each workflow whose stage table has a `Sensitive route` column carries one paragraph above that table: the labels, the project's labels, and the tier the route counts as. A project may add labels and never take one away: a cloned project's file should not switch a check off. Each table shows its own lenses and later offer; Software Delivery's shows the route's models.

- **The install fills it in.** `config.json` keeps the `sensitive` key, with the same fields and limits. The renderer writes the key's labels and tier into every workflow with the column: the shipped files, the person's own, and a stage table an edit puts in the rules file. A saved workflow copy never holds the paragraph.
- **A saved edit of the `sensitive` part follows it.** `replace`, `add-after` and `remove` apply to the paragraph. After a `replace` or a `remove`, one sentence keeps the project's labels.
- **Shipped files that change are reported and checked.** Each has a line with its source and output hashes; the install refuses one whose source is not the commit's or whose output is not what was reported.
- **Social Media Post, Website and Article offer the security pair.** Social Media Post offers it on the sensitive route, and all three offer it once more when the route wasn't taken. A workflow the person made offers what its own table says.
- **An unanswered offer is no longer repeated** in each hand-off and the result. The later offer in the stage table is the backstop.

## Why

The rules file goes to every kind of work, and it repeated what Scriptorium sets and the stage table prints.

## What was weighed

- **The page writes the list into the workflow files, and the install does nothing.** Not taken: one changed label would save frozen copies of all the shipped files, and an installed configuration with only the key would lose its list without a word.
- **The list stays in the rules file.** Every session would then see it, workflow file read or not. Not taken, and this is the cost: a session that skips its workflow file never sees the list. The rules tell it to read that file before any stage runs.

## How this was decided

- **2026-12-30.** Article joined the shipped playbooks and offers the pair once more too (PACT-513).
