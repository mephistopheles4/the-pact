# Pact tools are opt-in

The pact's tools are something the owner chooses. A `tools` list in the home configuration turns each one on; with no list, or an empty one, none installs. The tools are `poster`, `cleaner`, `clef`, `signet` and `linear-app`.

## What holds

- **The list.** The gate holds a fixed list of tool names, in one place ([ADR 0238](0238-each-shared-list-has-one-home.md)). The home configuration's `tools` key takes unique names from it, matched exactly. `coverage`, a tool the pact removed, is skipped with a note ([ADR 0235](0235-the-coverage-hint-is-removed.md)). A bad value refuses with `config-tools`. A project configuration may not hold the key (`project-key`), so a cloned repo can't install code into the home folder.
- **Where a tool lives.** Its source is `pact/tools/<name>.mts`, and it installs to `~/.pact/tools/<name>.mjs`. A module a tool loads installs beside it when a tool that needs it is on.
- **The checks.** Seam A takes `--tools`, classifies a tool by path and name (`tool-path`, `tool-file-name`), runs the text scanner on it, and lists it for install only when named; a name with no file refuses (`tools-not-in-pact`). The renderer prints one `TOOLS` line, `none` or the names, and the install refuses one that is missing or out of place, or a tool reported with no configuration.
- **The live file.** A tool turned off is deleted at the next install. An unrecorded file at its path refuses (`unlisted-live`), and a changed live tool is drift, never "Yours, left as is": unlike an agent file, a tool can run with the owner's credentials.
- **The rule.** `poster`, `cleaner` and `signet` each fill a marked part of the rules file, which sits empty in the source and which no edit may target. The rule is rendered only while its tool is on, and turning it on changes the rendered hash, so the go-ahead for an apply binds the choice the dry run showed.
- **The dry run** gives a `Tools:` block, and a `WARN` line for each tool on, naming where it installs and what it does.
- **Scriptorium** has a "Pact tools" section in its Settings. No preset turns a tool on, and a shared builder file holding `tools` is refused.

Agent identity is a switch in `settings`, not a tool on this list.

## Why

- **Not every person wants code that posts to GitHub on their machine.** Opt-in keeps it off unless the owner ticks it.
- **A session never meets a rule for a tool it doesn't have.** The rule is rendered only while its tool is on.

## What was weighed

- **A project configuration turning a tool on.** Not taken: a project file comes with a cloned repo, and a tool installs into the home folder.
- **A tool folder outside the payload folder.** Not taken: the bootstrap's filter, the install core's staging check and seam A's walk would each need changing.
- **A fallback rule ("if the poster is installed, use it") in every render.** Not taken: a rule present only while its tool is on can't misdirect a session without it.
- **Content checks on the tool's code,** such as the import and spawn rules #256 proposed. Not taken: [ADR 0069](0069-the-pact-is-vetted-like-a-skill.md) holds; the gate checks install mechanics, and the owner vets what the pact's files say.

## How this was decided

- **2026-10-13.** #280, the owner's decision in chat, with the poster as the first tool.
- **2026-12-23.** PACT-403: the page names today's six tools and paths. It no longer says commands work the same way, since those are on by default. The cloud copy is gone, and so is the note on rolling back to a pact from before #280.
- **2026-12-24.** PACT-392: `coverage` is off the list, and a configuration that still names it installs.
- **2026-12-24.** PACT-450: the gate's scripts share one list of tool names. The page keeps the names beside its descriptions, and a test holds them equal to that list.
