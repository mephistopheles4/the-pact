# Antigravity's rules name its agents' models

PACT-384. Amends [ADR 0182](0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md) and, with [ADR 0226](0226-each-harness-builds-on-the-model-and-effort-public-data-favours.md), replaces ADR 0220: Antigravity's `agentModels` (`inherit` for the lenses, `flash` for `scout`) no longer hold.

## Decision

- **The agent files hold no model line.** The built-in `agentModels` for Antigravity goes.
- **One line in Antigravity's rules names each agent's model and effort,** right after the models line. The install builds it from each agent's saved model and effort, so a change to an agent shows there after the next install. It is grouped by model, the largest group last.
- **It uses Antigravity's display names,** such as `Gemini Neon (Low)`. A harness description gains `agentModelNames`, from a finished model id to its display name. A person's own entry may add names.
- **An agent the line can't name is left out of it,** and the line then names every other agent in full, so "any other" never covers it. This happens when its model has no display name (it runs on the session's model, and the dry run says so), or when its file names a model: a person's own `agentModels` value, or a model named outright.
- **The line stands in the rules file,** because `~/.pact/work.md` is one file for every harness.

## Why

A session on agy 1.6.3 can name any Gemini model and its effort when it starts an agent. Tested on Windows with one personal account, reading the model from each agent's own conversation record:

| Agent file says | Session asks for | The agent ran on |
| --- | --- | --- |
| no model | Gemini Helium (Low) | Helium |
| no model | nothing | the session's model |
| `inherit` | Gemini Helium (Low) | the session's model, with no error |
| `flash` | Gemini Helium (Low) | `flash`, with no error |

So a rule alone would do nothing while the files name a model. Model ids such as `gemini-helium-low` are refused; the refusal lists the display names, which `agy models` prints too.

With this, a lens runs on the planning model whatever model its session is on, and `scout` runs on the light model as it does in the other two harnesses.

## What it costs

- A session that forgets to name a model runs the agent on its own model. The lenses did that before. `scout` loses its cheaper `flash`.
- The names are Antigravity's own text. If it renames a model, the known list must change with it.
- An own harness in Antigravity's agent format needs `agentModelNames`, or its agents run on the session's model. Before, their files named the model.
- Not tested: macOS, Linux, the app and other account types. Antigravity's changelog limits naming a model to personal Google accounts with the main session on a Gemini model.
