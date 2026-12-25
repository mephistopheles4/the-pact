# Reviewing agents get explicit tool allow-lists

`scout` and seven of the eight lenses each carry a `tools:` line naming every tool they may use, and in Claude Code anything unlisted, every MCP connector included, is absent. Codex holds the list only as an instruction, and Antigravity adds a few tools ([ADR 0135](0135-each-lens-is-its-question-and-report-shape.md)). They get `Read`, `Glob` and `Grep`; `adversarial-lens` also gets `WebFetch` and `WebSearch`. `behaviour-lens` is the exception: it has to run the change with whatever tools the harness offers, so it carries a deny-list, `Write`, `Edit`, `NotebookEdit` and `Agent`.

## Why

- **A deny-list leaks.** An agent that only denies a few tools inherits mail, drive, calendar and browser connectors, and every new connector joins silently. `behaviour-lens` pays that cost.
- **Each tool has a stated reason.** `adversarial-lens` has the web to find evidence for an attack path; the other read-only agents need none.
- **It is not a sandbox, and says so.** `behaviour-lens` has a shell, which can still write files and reach the network. What stands behind that is the harness's own controls, as the [threat model](../threat-model.md) says.
- **No gate check holds the lists.** The owner vets them in the diff ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)).
- **Consistent with the owner's private research,** which holds least privilege as a candidate rule.

## How this was decided

- **2026-09-26** — `plan-reviewer`'s first round ruled that an allowlist is access control, so the plan went through `security-reviewer` and the build through `security-builder`. The owner's dispositions of the nine security findings, and the fresh-session check of every agent's actual tools, are told in [the agent names and allowlists log](../log/older.md#plain-agent-names-and-allowlists-that-were-checked-against-the-real-tools). Built in `3828f29`.
- **2026-09-26** — The fresh-session check found `LSP` and `TodoWrite` in no agent and not in the main session either: this Claude Code build does not have them. The owner removed both from the four lines in `d0ae7f1`, which changes nothing any agent can do. `ToolSearch` stays on `result-checker`, though it was not granted in that run, in case its browser tools are ever deferred.
- **Accepted risk:** `builder` keeps `Skill`, which can load any skill from any repo. It had it before, so this is no regression. A probe found that a forked skill run from inside `builder` got `builder`'s tools, not wider ones.
- **2026-12-24.** PACT-409: the page names today's agents and their tools. The four builders and checkers it was written for are gone ([ADR 0010](0010-build-in-the-main-session-with-process-tiers.md)), and with them the controls that applied to those agents alone. The list is a hard limit only in Claude Code, and the page says what it is elsewhere.
