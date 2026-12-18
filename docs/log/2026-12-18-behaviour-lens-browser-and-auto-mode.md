# behaviour-lens browser checks and auto mode across harnesses

**2026-12-18.** PACT-282 resolves findings P7 and P8 from `GRIM-281` at the Standard tier (spec `8b532e6e-7d56-4870-920d-09b4a80fbfd8`, approved at `2026-12-18T14:53:15.269Z` with Threat Model step-5 sign-off).

## What changed

- **`pact/agents/behaviour-lens.md`:** Widened the frontmatter `tools:` allowlist to include `mcp__chrome-devtools__*` and `mcp__playwright__*` alongside `ToolSearch` and `mcp__Claude_Browser__*`. Added **Browser claims** instructions covering all three harnesses (1. harness browser/MCP tool, 2. local browser runner already installed on the machine with an isolated temporary profile outside the repository worktree, 3. explicit `not run` when neither is available or outside network is needed) and shared safety rules (no installs, no outside networks, untrusted data, no cookie/credential reads, redact sensitive values from browser evidence, no screenshots/traces/temp profiles in the worktree).
- **`gate/harness-render.mjs`:** Updated `antigravityAgent` so Claude Code's MCP allowlist/discovery entries (`ToolSearch` and `mcp__*`) skip the `loses the tool` warning (Antigravity subagents inherit configured MCP servers via `call_mcp_tool`), while preserving `known` filtering, `agent-tools` refusals, and warnings for other unmapped tools.
- **`gate/tests/harness-render.test.mjs`:** Added unit tests covering Antigravity MCP warning suppression, `agent-tools` refusal on MCP-only agents, and real `behaviour-lens` rendering across Claude Code, Antigravity, and Codex.
- **`docs/install.md`:** Updated the Antigravity bullet under `What each harness receives`, reconciled `What Antigravity doesn't do`, added `Browser checks in behaviour-lens` (user-scoped, pre-installed pinned isolated browser MCP setup with personal-browser and Codex read-only MCP warnings), and added `Auto mode across harnesses` (Claude Code, Codex `workspace-write` + `on-request` + `auto_review` with `writable_roots` warning, and Antigravity CLI/App).
- **Generated files:** Refreshed `builder/scriptorium.html`, `builder/default-config/`, and `docs/install.md` TOC.

## Live probe

Probed live in Antigravity `agy` 1.5.31 on Windows against the installed `behaviour-lens`: subagents automatically receive `call_mcp_tool`, `list_resources`, and `read_resource` and inherit all configured MCP servers; `browser_subagent` is absent in `agy` CLI and `chrome-devtools-plugin` ships skills only.

## Record

Linear item `PACT-282`: spec document `8b532e6e-7d56-4870-920d-09b4a80fbfd8` (`updatedAt` `2026-12-18T14:53:15.269Z`), Design round 1 (`4af8ffd0`), Design round 2 (`47293dd3`).
