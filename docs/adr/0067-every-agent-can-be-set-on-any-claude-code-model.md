# Every agent can be set, on any Claude Code model

A configuration's `agents` key may set the model and effort of every agent the pact ships, `scout` included. The pact's defaults are suggestions from its research; people bring their own expertise to them, so nothing in the agents is locked.

## What holds

- **The model is a shape, not a list.** A model is one word: no space or line break, at most 128 characters ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)). Role names (`planning`, `executor`, `light`), aliases, full model IDs and provider IDs all fit it. The renderer, the install and the builder each check the shape.
- **Five efforts:** `low`, `medium`, `high`, `xhigh` and `max`.
- **A setting changes only the agent file's model and effort lines,** so it can never add a tool. The renderer (`renderAgent` in `gates/render-core.mjs`) and the install (`checkAgentFile` in `gates/install-renders.mts`) each compare the rendered file with the committed one, line by line.
- **`scout` is an agent like the others,** in `pact/agents/`, with no seal. The renderer refuses to set an agent that carries a seal, and none does.
- **The model is the person's own text.** The dry run shows it in backticks. The installed rules file, which every session reads and may quote, names a model it doesn't know only as "a custom model"; it knows the three roles, `opus`, `sonnet`, `haiku`, `fable` and `inherit`. A refusal names the agent and the rule broken, never the value.
- **No setting is marked as untested.** The dry run lists each one plainly, and the security-defaults line covers the configuration's parts, not its agents. The pact does not security-test settings it doesn't ship, and people may run what they want.
- **The builder's model menus.** The Agents dialog offers each app's own models, those saved for it, and the `models` list in `builder.json`. A role reaches an agent's file as its one word, and a Claude short name in lower case; anything else reaches it as typed.

A harness other than Claude Code takes its own models; [Where the pact installs](../install.md#where-the-pact-installs) covers `agentModels`.

## Why

- **The owner's position.** The pact suggests and the person decides. A model list the gate fixed, and a locked `scout`, told people how to do their jobs.
- **A shape bounds what a list bounded.** The list's work was to keep a configuration from writing anything but a model into an agent's frontmatter. One word on one line does the same, and the line-by-line comparison stands behind it.

## What was weighed

- **A floor for the shell and web lenses, or a mark on their reports.** Rejected: the dry run lists the setting, and nothing more. The risk is that a lens on a weaker setting may follow instructions planted in the code it reviews, or send a secret out. The same goes for `integrity-lens`, which reads the gate's own bad cases: a cheaper model reads them less well, and may refuse security work partway. The owner accepted that.
- **A token-shape scan on the model value.** Dismissed: with the notice naming only "a custom model", a key-shaped model reaches only the person's own files and the dry run.

## How this was decided

- **#262,** spec addendum S15 to S20, the owner's decision in chat. It reversed an earlier fix from the security pair's read, which had the security-defaults line name a lens off its default.
- **2026-12-23.** PACT-403: the page takes ADR 0069's looser shape and the role names. It drops the contract files, which the repo no longer holds, and the claim that the pact installs into Claude Code alone. That a setting changes only two lines moved here from ADR 0027.
- **2026-12-24.** PACT-429: the Models list left Settings, since the Agents dialog now holds every model ([ADR 0237](0237-one-agents-panel-sets-every-model-and-effort.md)). A saved list is still kept and offered.
- **2026-12-24.** PACT-451: `checkAgentFile` moved to `gates/install-renders.mts`.
