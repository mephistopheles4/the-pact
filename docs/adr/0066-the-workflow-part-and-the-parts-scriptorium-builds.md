# The workflow part, and the parts Scriptorium builds

A person changes the pact's text through named parts, and Scriptorium builds each one: `moves`, `tiers`, `sensitive`, `workflow`, `lenses`, `qualities` and `cost-limits`. Each question has one table: the lens table is a roster of questions, the tier table holds the models, and each workflow's stage table joins the two.

## The parts

- **Only a home configuration edits a part.** A project configuration edits none, though its own qualities and cost limits take the place of the person's in that repo, behind a line of their own in the dry run.
- **The offers paragraph sits outside every part,** so no edit of a part reaches it.
- **The security-defaults line.** An edit to any part but `moves` gets one dry-run line, before every other warning. It names the parts and says whether the configuration changed since the last install. Nothing refuses an edit, since a person may narrow a part of their own configuration. An edit to the moves shows as an ordinary warning.
- **`builder/parts.mjs` is the one source** for the default data, the compiler and the builder's checks. `build.mts` and the page both use it, so the page and the check compile the same way. The default data compiles byte for byte to the pact's own text, and `build.mts` refuses to build when it doesn't.
- **The builder's checks.** It refuses a stage with two default ways on, and default ways on that go in a circle. It takes every text field as one line, and caps the length of each but a move's text. One lens of a pair alone on an offer is a warning, except in a playbook of the `general` kind that isn't the default ([ADR 0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md)).
- **The page** edits the workflow on a canvas, with a run-through and a tour. It draws the links on a 2D canvas, because the page's content check refuses the address an SVG element needs. A part is saved as an edit only when its text differs from the default's.
- **The moves** are edited as text, whole.
- **A skill or command** can stand at a stage, offered or used, with its own condition. The stage table has a Skills column only when one does.

## Each workflow is its own file

The rules file carries a short routing table, and each workflow is a playbook in `~/.pact/workflows/`. A person changes or adds one through `workflows` in `config.json` ([Scriptorium](../scriptorium.md#playbooks-of-your-own)). An older `blocks/workflow.md` that holds a whole stage table still renders.

- **Why:** Codex and Antigravity cap the rules file's size, and a second full stage table would have pushed toward those caps.
- **Not taken: editing `~/.pact/workflows/` directly.** It would skip the checks every block gets: the text scan, the digest, the recorded diff and the security-defaults line.

## The sensitive labels are data

Labels and route are saved in the `sensitive` key, and the pact's own sentence is filled around them, above each stage table that has the route ([ADR 0222](0222-the-sensitive-work-list-lives-in-the-workflow-files.md), [Updating later](../install.md#updating-later)).

- **Why:** a saved block froze a copy of the policy's wording, so a later fix to it never reached that person. The side taken is one copy of the wording over freedom to reword it.
- **Not taken: dropping the older edit.** An edit to the `sensitive` part still renders, with a warning, and can still reword the policy. Nothing rewrites a person's file.

## The session usage line

`usage-pause-session` is the 5-hour line beside the weekly one: a whole number from 0 to 100, unset by default. A project may only set it tighter, and where the person has none, any project value is tighter.

## Why

- **One table per question.** The lens table and the workflow table had repeated each other's agents column.
- **One module for the graph.** A second compiler, in the page or in a test, would drift from the first.
- **A pointer, not a refusal.** The parts are the person's to change, and refusing a wording would need a parser of prose. The line makes the change hard to miss in the dry run.
- **The canvas stayed on the owner's word:** "the prototype was sooooo good, we need to keep it and polish it".

## The risks

- A part edited by hand, or a builder file edited outside the page, skips the builder's checks. The dry run's line, and the person's reading of the rendered parts, are the control.
- Any part, the moves included, can carry text that narrows a default, and an edit to the moves doesn't raise the security-defaults line.
- The QA pair at every build is the default workflow's, so an edit can take it out.

The threat model accepts these under [The pact gets loosened](../threat-model.md#accepted-threat-classes).

## How this was decided

- **2026-10-12.** Decided in mephistopheles4/the-pact#262, phase 2: four parts (`tiers`, `sensitive`, `workflow`, `lenses`), one table per question (option A of #143), and the canvas, relayed by the head chef. The session usage line came from #142. Skills at a stage, and each move's text as a part, were the owner's, from chat.
- **Later.** `qualities` became a part ([ADR 0068](0068-qualities-a-list-each-lens-checks-against.md)), then `cost-limits` (#278). The checks on a block's wording and imports went ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)).
- **2026-12-01.** PACT-142 gave each workflow its own file. Its reasons were in [spec 0020](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0020-multi-workflow-playbook.md), which the repo no longer holds.
- **2026-12-04.** PACT-155 made the sensitive labels data. Its reasons were in [spec 0022](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0022-sensitive-work-as-settings.md), also gone from the repo.
- **2026-12-23.** PACT-405 rewrote the page to say what holds.
