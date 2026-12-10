# Stacks merge with gh stack merge

PACT-255. Once PACT-249 dropped the pin rule, nothing asked for a merge pinned to a head, but some text still did. It told sessions never to use `gh stack merge`, and the guard's refusal of a plain `gh stack merge` said the same (GRIM-401 audit item 6). The owner wants stacks merged with `gh stack merge`.

- `pact/review.md` (Stacked pull requests): a stack merges with `stack merge <top> --yes --squash`, read back until each pull request shows merged. The asynchronous merge, its `sha` and its status polling are gone.
- `docs/agents/issue-tracker.md` (Merge it): a stack merges with `stack merge`, and a single pull request with `pr merge <n> --squash`.
- `docs/agents/agent-apps.md`, `docs/rule-reasons.md` and the threat model's merges line drop the pin.
- `pact/guard/guard.mjs`: where the identity parser still refuses a plain `gh stack` write, its reason sends the call through `gh-app.mjs gh … -- stack <args>`, `stack merge` included. `builder/scriptorium.html` is rebuilt.

**Record**

- Linear PACT-255: the issue's plan, and the Test round comment for PR 837 with each lens report.
