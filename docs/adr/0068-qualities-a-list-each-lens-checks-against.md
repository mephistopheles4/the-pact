# Qualities: a list each lens checks against

The work file, `~/.pact/work.md`, has a `## Qualities` section: the qualities that matter in the owner's work, each with how it is measured, the lens that checks it, and how much is enough. A project may hold a list of its own.

## What holds

- **The `qualities` part.** A table of Quality, Measure, Lens and Enough. The default holds the nine ISO/IEC 25010:2023 qualities. The rows are not ranked ([ADR 0073](0073-the-qualities-are-a-list-not-a-ranking.md)). Enough may hold a level and the names of the costs that hold a quality's lenses back ([ADR 0079](0079-a-cost-reaches-lenses-only-through-enough.md)). The text after the part says how to use it: size the work and write acceptance claims from the measures, and have each spec name the qualities that pull against each other, the side taken and the driver that decides it.
- **An open part.** A home configuration may edit it. An edit gets the dry run's security-defaults line, since dropping the Security row weakens a default.
- **The review procedure hands the rows over.** `pact/review.md` has the session give each lens the Qualities and Cost limits rows with the report template.
- **A project's own list.** A project's `.claude/pact-config.json` may hold a `qualities` key: one to nine rows, each a `quality`, a `measure` (which may be empty) and a list of `lenses`, with an optional `enough` and `enoughCosts`, every field one line of text. The renderer compiles a table from those fields alone, under fixed text saying the list takes the place of the home list in that project. A bar in a field is escaped.
- **A list may loosen.** A project's `qualities`, and the `costLimits` that need it ([ADR 0078](0078-a-projects-cost-limits-are-the-second-allowance-that-is-not-only-tighter.md)), are the only things a project configuration may set that are not a tighter value. The project's dry run points at them with a security-defaults line.
- **The builder** edits the list, and gives each lens one or more qualities.

## Why

- **The lenses asked their question with no sense of what mattered.** A lens checked a change against its claims, but nothing told it what this work cares about. A list with measures gives every lens the same view, and gives the owner one place to set it.
- **A measure turns a quality into a claim.** "Reliable" can't fail; "a failure, and the recovery accepted" can. Writing claims from the measures is how the list reaches the tests.
- **Projects differ in what matters.** A tool's qualities are not a service's.

## What was weighed

- **The project allowance loosens.** A project's list can drop the Security row in that repo. The owner runs the project install and reads its dry run, and the renderer takes only the one-line fields. Neither guards a settings file a cloned repo carries, which no install wrote: [ADR 0236](0236-one-project-settings-file-read-by-every-harness.md) holds that risk.
- **Strict checks on the project's fields** (the nine names exactly, a length cap, no URL), as #273's proposal had them. Dropped under [ADR 0069](0069-the-pact-is-vetted-like-a-skill.md): the gate checks install mechanics only, so each field only has to stay on one line, which keeps the table a table. Which qualities and measures a project lists is the owner's to judge.
- **Putting the list in the offers paragraph.** Rejected: the list is a part a person edits, so it sits in its own section.

## How this was decided

- **#262,** addendum 2, from #273's agreed proposal; the owner's decision in chat.
- **2026-12-23.** PACT-403: the page folds in ADRs 0073, 0078 and 0079, and its file is renamed, since the list is not ranked. The lens files no longer say how to check a row, and a missing measure no longer brings an add-or-skip question, so neither is claimed here.
- **2026-12-24.** PACT-443: every harness reads a project's settings file, so the reasons a looser list was safe no longer cover a file a cloned repo carries.
