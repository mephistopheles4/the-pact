# Lens files ship unsealed in pact/agents

The lenses live in `pact/agents/` as plain agent files, beside `scout`. None is sealed, and none has a contract file ([ADR 0135](0135-each-lens-is-its-question-and-report-shape.md)).

## Why

- **The owner chose the existing place.** "im not sure we need to save them to familiars/ agents/ is fine, no need to reinvent the wheel."
- **The install and the gate already handle `pact/agents/`.** Seam A, the install's check of the files it stages, reads every file there. The lenses needed no new path.
- **The cost is a missing check.** Nothing checks what a lens file says or which tools it lists. The reviews a change goes through, and the owner's reading of the diff, are what catch a bad one ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)).

## How this was decided

- **2026-10-05** — Decided in mephistopheles4/the-pact#47, departing from revision 7 of #35's spec, which had both lenses as sealed familiars (comment 6003969495).
- **2026-12-24.** PACT-409: the page covers every lens and today's folder. The contracts, `familiars/` and the tool allow-list it named are gone (ADRs 0135, [0230](0230-the-familiars-folder-goes.md) and 0069).
