# 2026-12-23: The lenses go back to medium, and the security pair to high (PACT-391)

The `effort:` lines of the eight lenses in `pact/agents/` go back to what they were before 2026-12-02: `high` for `adversarial-lens` and `data-lens`, `medium` for the other six. `scout` stays at `low`. [ADR 0228](../adr/0228-the-lenses-go-back-to-medium-and-the-security-pair-to-high.md) gives the reasons.

- **Harnesses.** Claude Code and Codex get the effort in each agent file, Antigravity in the line of its rules that names each agent's model.
- **A saved effort** in `config.json` still goes over the default.
- **Not measured:** the extra usage.

## Record

- `PACT-391`: the issue and its comments.
