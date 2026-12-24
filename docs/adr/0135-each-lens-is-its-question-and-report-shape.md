# Each lens is its question and report shape

A lens file holds its question, its red step, its own method and what it adds to the report, and the rules it carries. It is short. What every lens shares, such as severities, states, the verdict and the cost limits, is in `pact/review.md` and the rows the session hands over. The agent's file is its own record, with no separate contract.

## Why

The owner's words: "i feel like deleting most of it to be honest, way too many rules", and "all we need to do is say, here is the workflow, here is the lense, write the report using this template, no? what am i missing?".

## What a lens may use

A lens's own file names its tools, and a lens gets only what its question needs. Codex can't hold a lens to that list; there it is an instruction. Antigravity limits its built-in tools to the list, but gives every agent a few more. Most lenses have `Read`, `Glob` and `Grep`. `adversarial-lens` adds the web, and `behaviour-lens` runs the change, so its file names what it may not use: writing and starting agents. A lens reads text that others wrote, and each added tool is one more way for that text to act.

## What was weighed

- **Naming a checklist, such as STRIDE, without its list.** Not taken, by the owner: the lens carries the names, since a one-line list fits. The longer text is a reference the lens reads only when its condition fits.

## Consequences

- A lens leans on the model's own knowledge of its method. No test runs a lens, so a lost catch shows only in use or in an eval round ([ADR 0136](0136-an-eval-round-is-evidence-the-owner-weighs.md)).
- A lens with nothing to review has no written stop, `conventions-lens` apart. It relies on the template's `inconclusive` verdict, which covers only something it was handed.
- A change that makes an accepted path easier, with no control removed or weakened, draws no finding.
- No lens says its report may be public. The read before posting covers that. The owner declined adding it back.
- `conventions-lens` doesn't rule out a person's own rules, and its rule on links covers only one that leads outside the working folder. The owner declined adding more back.
- The contracts' history is in git only.

## How this was decided

- **2026-11-03.** #464 T5 cut each lens to at most 300 words and `scout` to 200, and retired the nine contracts. The owner's answers came through the session leading the work, as its decisions 600 and 602.
- **2026-11-26.** PACT-114 cut the tests that held the word limits, so length is now a matter for review.
- **2026-12-23.** PACT-402 moved what a lens may use here from ADR 0046, which is deleted. PACT-394 removed the empty `familiars/` folder ([ADR 0230](0230-the-familiars-folder-goes.md)). PACT-405 rewrote the page to say what holds; that day a lens was 275 to 441 words, and `scout` 192.
