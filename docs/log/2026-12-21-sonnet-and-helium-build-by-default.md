# 2026-12-21: Sonnet and Helium build by default (PACT-366)

The pact's default builder is the cheaper model again: `sonnet` on Claude Code and Gemini Helium on Antigravity, with every tier building at medium. [ADR 0220](https://github.com/mephistopheles4/the-pact/blob/3f1ef1df85b90d061d9d1d2430f33ccbf18499e0/docs/adr/0220-the-executor-is-a-cheaper-model-again.md) gives the reasons.

- **Models.** `harnesses/known.json`: Claude's executor is `sonnet`; Antigravity's executor is `gemini-helium-<effort>` and its `light` is `gemini-helium-low`.
- **Efforts.** `builder/presets/level-3-full.json`: Quick and Standard build at `medium`, as Thorough and the sensitive route already did.
- **Probes on `agy 1.6.1`.** A session started with `gemini-helium-low` ran on `gemini-4-helium`. A `scout` subagent, on `flash`, ran on `gemini-4-hydrogen-tiered-high`.

## Record

- `PACT-366`: the issue, its spec document and its comments.
