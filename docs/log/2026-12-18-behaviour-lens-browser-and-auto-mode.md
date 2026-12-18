# behaviour-lens browser checks and auto mode across harnesses

**2026-12-18.** PACT-282 resolves findings P7 and P8 from `GRIM-281` at the Standard tier (spec `8b532e6e-7d56-4870-920d-09b4a80fbfd8`, revised per owner decisions 88 & 89).

## What changed

- **`pact/agents/behaviour-lens.md`:** Replaced the Claude-specific `tools:` line (`ToolSearch`, `mcp__Claude_Browser__*`) with `disallowedTools: Write, Edit, NotebookEdit, Agent` so Claude Code inherits the session's read, shell, and MCP tools without tying the lens to specific browser server names. Official Claude Code sub-agents documentation (`https://code.claude.com/docs/en/sub-agents.md`, lines 480–529) confirms that bare `mcp__*` is honoured only in `disallowedTools`, not in `tools` (`tools` requires a specific server name `mcp__<server>__*`), and that omitting `tools` while setting `disallowedTools` inherits the remaining tool pool including all session MCP servers. Added **Browser claims** instructions covering all three harnesses (1. whatever browser testing tools are available, such as Chrome DevTools or Playwright MCP or a built-in browser tool, 2. a local browser runner already installed on the machine with an isolated temporary profile outside the repository worktree, 3. explicit `not run` when neither is available or outside network is needed) and shared safety rules (no installs, no outside networks, untrusted data, no cookie/credential reads, redact sensitive values from browser evidence, no screenshots/traces/temp profiles in the worktree).
- **`gate/render-core.mjs` & `gate/install-core.mjs`:** Accepted agents that omit `tools:` and restrict via `disallowedTools:` and kept them classified as `security-set` and `egress` (since omitting `tools:` inherits shell and MCP tools).
- **`gate/harness-render.mjs`:** Updated `antigravityAgent` to map `disallowedTools`-only agents from the default local tool pool (`Read`, `Glob`, `Grep`, `Bash` minus disallowed tools) to Antigravity's tool names (`view_file`, `find_by_name`, `grep_search`, `run_command`), and to skip `loses the tool` warnings for Claude Code's MCP allowlist/discovery entries (`ToolSearch`, `mcp__*`), while preserving `known` filtering, `agent-tools` refusals, and warnings for other unmapped tools.
- **`gate/tests/harness-render.test.mjs`:** Added unit tests covering Antigravity MCP warning suppression, `agent-tools` refusal on MCP-only agents, and real `behaviour-lens` rendering across Claude Code (`disallowedTools` without `tools:` or server names), Antigravity (zero `loses` warnings), and Codex (locked `[features]` and verbatim instructions body).
- **`docs/install.md`:** Updated the Antigravity bullet under `What each harness receives`, reconciled `What Antigravity doesn't do` (citing both the `agy 1.2.14` and `agy 1.5.31` probes), added `Browser checks in behaviour-lens` (harness-agnostic browser MCP guidance, user-scoped pre-installed pinned `--isolated` setup, personal-browser and Codex read-only MCP warnings), and added `Auto mode across harnesses` (Claude Code, Codex `workspace-write` + `on-request` + `auto_review` with `writable_roots` warning, and Antigravity CLI/App).
- **Generated files:** Refreshed `builder/scriptorium.html`, `builder/default-config/`, and `docs/install.md` TOC.

## Live probe

Probed live in Antigravity `agy` 1.5.31 on Windows against the installed `behaviour-lens`: subagents automatically receive `call_mcp_tool`, `list_resources`, and `read_resource` and inherit all configured MCP servers; `browser_subagent` is absent in `agy` CLI and `chrome-devtools-plugin` ships skills only.

## Record

Linear item `PACT-282`: spec document `8b532e6e-7d56-4870-920d-09b4a80fbfd8`, Design round 1 (`4af8ffd0`), Design round 2 (`47293dd3`), Test round 1 (`f53e1eaa`), and Test round 2 on the revised head.
