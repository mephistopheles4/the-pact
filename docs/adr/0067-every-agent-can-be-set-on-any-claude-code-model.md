# Every agent can be set, on any Claude Code model

A configuration's `agents` key may set the model and effort of every agent the pact ships, `scout` included. The model is any one word, and the effort is one of five. The pact's defaults are suggestions from its research; people bring their own expertise to them, so no agent is locked.

- **The model is a shape, not a list.** It is one word: no space or line break, at most 128 characters. That takes the roles `planning`, `executor` and `light`, Claude Code's aliases, and full and provider model IDs. A value YAML can't read as text is refused when the install reads the rendered agent file ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)). The renderer, the install and the builder each hold the shape, and tests hold the copies equal.
- **Five efforts:** `low`, `medium`, `high`, `xhigh` and `max`.
- **A setting changes only the model and effort lines** of the agent's file, so none adds a tool. The renderer checks that, and the install compares the rendered file with the committed one line by line.
- **`scout` ships unsealed from `pact/agents/`,** like the lenses. The renderer refuses to set an agent that carries a seal, and none does.
- **The model is the person's own text.** The dry run's warnings and the review files carry it. The installed rules file, which every session reads and may quote, names a model other than a role or an alias only as "a custom model". A refusal names the agent and the rule broken, never the value.
- **No setting is marked.** The dry run lists each setting plainly, and the security-defaults line never names one. The pact does not security-test settings it doesn't ship, and people may run what they want.
- **The builder's Models list,** in Settings, starts as the three roles and feeds every model dropdown: the tiers, the sensitive route, the stages and the agents. A role reaches an agent's file as its one word, a Claude short name in lower case, and anything else as typed. The builder file keeps the list under a `models` key.

## Why

- **The owner's position.** The pact suggests and the person decides. A model list the gate fixed, and a locked `scout`, told people how to do their jobs.
- **A shape bounds what a list bounded.** The list's work was to keep a configuration from writing anything but a model into an agent's frontmatter. One word stays on its one line, and the line-by-line check catches any other change.

## What was weighed

- **A floor for the shell and web lenses, or a mark on their reports.** Not taken: the dry run lists the setting, and nothing more. The risk is that a lens on a weaker setting may follow instructions planted in the code it reviews, or send a secret out. `integrity-lens`, which reads the gate's own bad cases, may on a cheaper model read them less well or refuse security work partway. The owner accepted that.
- **A scan of the model value for the shape of a key.** Not taken: a key-shaped model reaches only the person's own files and the dry run, which is shared by verdict and counts only.

## How this was decided

- **2026-10-12.** Decided by the owner in chat, on mephistopheles4/the-pact#262 (spec addendum S15 to S20). Before it, ADR 0027 locked `scout`, took two models and three efforts, and marked a security-set lens's setting "override, not security-tested".
- **Later.** [ADR 0069](0069-the-pact-is-vetted-like-a-skill.md) widened the model from one plain word of a checked shape to any one word. The three roles joined the names a model may take.
- **2026-12-23.** PACT-405 rewrote the page to say what holds, took in what was still true of ADR 0027, and deleted that page.
