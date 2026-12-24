# This repo's rules live in AGENTS.md and the docs it links; CLAUDE.md imports it

The rules for working on this repo live in the root [`AGENTS.md`](../../AGENTS.md) and the docs it links, whichever agent reads them. `AGENTS.md` holds what every session needs, and [ADR 0075](0075-agents-md-holds-only-what-every-session-needs.md) says why the rest sits in `docs/agents/`. The root [`CLAUDE.md`](../../CLAUDE.md) holds a heading, one `@AGENTS.md` import line and a comment that explains it, and no rules. Only notes specific to Claude Code would go below the import, and there are none.

Both are different files from [`pact/rules.md`](../../pact/rules.md), which is the pact itself and installs for every project.

## Why

- **One place for every rule.** A rule split between two files drifts. Any agent that reads `AGENTS.md` gets the same rules.
- **Claude Code gets them without a copy.** It expands the import at launch.
- **Rules for the repo are not the pact.** `pact/` is a payload that changes every session in every repo once installed. The rules for editing this repo govern only this repo, so they sit at the root, apart from the payload.

## How this was decided

- **2026-09-27.** The owner asked for both root files: `AGENTS.md` as the constitution, `CLAUDE.md` for what is specific to Claude Code. The first draft put the "Agent skills" block in `CLAUDE.md`, as the setup skill says to. The owner asked why, since those facts apply to any agent, and the block moved to `AGENTS.md`. Set up in `804e25a`, and told in [the repo rules and tracker log](../log/older.md#the-repos-own-rules-and-a-tracker-for-a-repo-that-doesnt-exist-yet).
- **2026-12-23.** PACT-404: the page still said every rule sits in `AGENTS.md` itself, and named the pact's old folder.
