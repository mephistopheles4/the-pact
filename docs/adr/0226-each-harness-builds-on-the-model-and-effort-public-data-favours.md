# Each harness builds on the model and effort public data favours

PACT-376. With [ADR 0227](0227-antigravitys-rules-name-its-agents-models.md), it replaces ADR 0220, which built on `sonnet` in Claude Code and set one Build effort for every harness.

## Decision

- **Models.** Claude Code plans and builds on `opus`, with `haiku` as `light`. These names follow the newest model Claude Code knows, which is 5.6 from Claude Code 2.1.354 on; an older one gives 5.5. Codex plans and builds on `gpt-6.3-astra`, with `gpt-6.2-sol` as `light`. Antigravity plans on `gemini-4-neon-<effort>` and uses `gemini-helium-<effort>` for the executor and `light`.
- **A cell may give one harness its own effort,** in brackets by harness id: `executor model, medium (claude: low, codex: medium, antigravity: high)`. The first effort is for a harness the cell doesn't name.
- **Default Build efforts.** Claude Code builds Quick and Standard at `low`, and Thorough and the sensitive route at `medium`. Codex builds at `medium` and Antigravity at `high`, in every tier.
- **The default's build cells name all three harnesses,** even where one's effort equals the first. Each harness then gets the sentence below and reads its own entry, and the first effort is left for a harness a person adds. Naming only the ones that differ left Codex with brackets its rules didn't explain.
- **A harness a table names gets one sentence** after its models line, telling the session to take the effort in the brackets.
- **An unknown name is refused where the harnesses are known:** in the `sensitive` key, and when a setup the page sent is saved. The builder warns, because a builder file doesn't say which harnesses the person described. The dry run warns for a table saved as text, which the pact doesn't refuse for its words.
- **Only tier and route cells take brackets.** An agent file keeps one effort for every harness. The page writes the brackets when an effort is changed there ([ADR 0237](0237-one-agents-panel-sets-every-model-and-effort.md)).

## Why

The owner chose to follow [SotAnalysis](https://sotanalysis.com/en/), a public comparison, instead of running more trials of our own. These are its figures as read on 2026-12-22. They are its estimates, with wide margins, and the score is its coding score. The cost is its estimated subscription cost of a typical task, relative to the first row of each harness.

| Harness | Model and effort | Score | Cost |
| --- | --- | --- | --- |
| Claude Code | Sonnet 5.6, medium | 55.3 | 1x |
| Claude Code | Sonnet 5.6, high | 59.9 | 2x |
| Claude Code | **Opus 5.6, low** | 62.8 | 1.7x |
| Claude Code | Opus 5.6, medium | 63.6 | 1.8x |
| Codex | Sol, medium | 56.5 | 1x |
| Codex | **Astra, medium** | 62.0 | 1.1x |
| Antigravity | Helium, medium | 43.1 | 1x |
| Antigravity | **Helium, high** | 53.9 | 2.6x |
| Antigravity | Neon, medium | 57.0 | 4.2x |

Antigravity builds on Helium because the owner asked for it as the builder. It came out on 2026-12-18 at the price of Hydrogen, the model before it, and secondary sources put it ahead on Artificial Analysis's index, 55 against 50; Google's own post was not read. The owner took it at high. Neon at medium scores 3.1 more, at 1.6 times its cost.

Our own two trials are small. On quality they agree with the table that Opus at low effort is a sound pick. On cost PACT-135 points the other way: there Opus, on the 5.5 models, was cheaper than Sonnet at medium, while the table has it at 1.7 times:

- **PACT-135** (2026-11-29, Opus 5.5 at low against Sonnet 5.5 at medium, four items): quality was about even, and Opus cost 18% less and took about a third less time. On the hard sensitive item Opus left claims without a test that could fail.
- **PACT-365** (one ticket, Opus 5.6 at low against Sonnet 5.6 at high): both had the same review result, and Opus used 8 to 16% less of the subscription. The trial ended early, when the owner chose the public data. One ticket is a hint, and it covers no Thorough or sensitive work.

Thorough and the sensitive route build at `medium` on Claude Code because of the item PACT-135 left under-tested.

## What it costs

- Astra and Opus cost more a run than the models they replace, and Helium at high costs 2.6 times Helium at medium, by the same estimates.
- On Claude Code and Codex one model plans, builds and runs the lenses, so a blind spot of that model has fewer chances to be caught.
- Grimoire reads the tier table to start sessions. A version that doesn't know the brackets can't read the default table, so update Grimoire to 0.328.0 or later before installing this.
- The default configuration now sets the `sensitive` key, because the route's Build cell differs from the pact's own text. The dry run says so.

## How this was decided

- **2026-12-23.** PACT-402: why Antigravity builds on Helium moved here from ADR 0220, which is deleted.
- **2026-12-24.** PACT-409: the page's control for efforts exists, and ADR 0237 holds it.
- **2026-12-24.** PACT-154: the page sends its setup, and a script saves it ([ADR 0241](0241-the-scriptorium-page-sends-its-setup-to-the-agent.md)).
