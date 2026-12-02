# 2026-12-02: subscription harnesses build on the flagship (PACT-135)

On flat-rate subscriptions, the flagship model at low effort uses less weekly quota than a mid-tier model at medium or high effort. PACT-135 updates default subscription models, Build efforts, and lens pins, and [ADR 0182](../adr/0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md) records why all three roles remain separate.

- **Models.** In `harnesses/known.json`, Claude's executor moves to `opus`, Antigravity's executor moves to `gemini-4-neon-<effort>`, and Antigravity's `light` model becomes `gemini-4-hydrogen-low`. Codex stays on `gpt-6.2-sol`, and `.github/workflows/claude.yml` stays on `claude-sonnet-5-5`.
- **Antigravity agent aliases.** Smoke testing `agy 1.5.21` showed that `~/.gemini/config/agents/*.md` rejects literal slugs (`gemini-4-neon-low`, `gemini-4-hydrogen-low`) and accepts `model: inherit` (`agy agents` discovered `probe-inherit` and `agy --agent probe-inherit -p="Say OK"` exited 0 with `OK`). Antigravity therefore keeps `agentModels: { "*": "inherit", "scout": "flash" }`.
- **Default Build efforts.** In `builder/presets/level-3-full.json`, Quick and Standard build at `low`, and Thorough and Sensitive build at `medium`.
- **Agent pins.** All six regular lenses (`behaviour-lens`, `integrity-lens`, `executability-lens`, `unstated-lens`, `conventions-lens`, `reader-lens`) pin `model: planning` at `effort: low`; the security pair (`adversarial-lens`, `data-lens`) pins `model: planning` at `effort: medium`; `scout` pins `model: light` at `effort: low`.
- **Effort clamping.** In `gate/harness-render.mjs`, valid efforts outside a harness's `efforts` list (such as `max` on Antigravity's four-effort list) clamp to a supported effort — down to the highest supported effort not above the request, or up to the lowest supported effort when below it — and emit a dry-run warning rather than refusing. Missing or unrecognised efforts still refuse `agent-effort`.
- **Scriptorium.** `builder/build.mjs` (`machineData()`) carries `decisionModel`; `builder/scriptorium.html` pre-ticks `Tools` boxes and restores `decisionModel` from the machine config, uses `clampEffort()` in `agentTable()`, adds `inherit` to Antigravity model choices, and starts newly added agents on `planning` at `medium` effort.
- **Docs and tests.** `docs/reference.md`, `docs/install.md`, and `README.md` match the updated defaults, and the gate test suites cover the new pins, clamp warnings, and Scriptorium state.

### Record

- `PACT-135` ([`docs/adr/0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md`](../adr/0182-subscription-harnesses-build-on-the-flagship-and-the-roles-stay.md)), [PR #718](https://github.com/mephistopheles4/the-pact/pull/718)
- Source check and 4-item paired trial (`PACT-135` issue description and comments)
- `agy 1.5.21` smoke probe confirming literal slugs drop while `model: inherit` loads and runs (`PACT-135` Test record)
- Test round 1 (`behaviour-lens`, `integrity-lens`, `conventions-lens`, `reader-lens`) & round 2 closing check (`PACT-135` Test record)
