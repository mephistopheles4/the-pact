# Antigravity's limits, re-checked on agy 1.6.1

**2026-12-20.** PACT-340, ticket T4 of PACT-336: every Antigravity claim the
pact relies on, checked against the current docs and the installed command
line. `harnesses/verified.json` cites this log for each Antigravity record it
re-dates.

## How

agy 1.6.1 on Windows 11, headless (`agy -p`) on `gemini-4-hydrogen-low`, each
case in a fresh throwaway home (`USERPROFILE` and `HOME`) and a scratch git
repo outside the tree. The sign-in reached those homes with no credential
copied. The MCP server in the tool probe was a twenty-line local script
written for it. Docs read the same day: Antigravity's hooks, subagents, build
plugins, rules, permissions, skills and CLI status line pages, and
`agy changelog` back to 1.5.32. The app and the editor, macOS and Linux were
not probed.

## Results, by Appendix A id

| Id | Result | How |
| --- | --- | --- |
| `agy-tool-limits` | **False in part.** An agent with `data-lens`'s list (`view_file`, `find_by_name`, `grep_search`) got `read_file`, `send_message`, `call_mcp_tool`, `list_resources`, `read_resource` and `manage_task`; with `tools: []`, the same less `read_file`. Through `call_mcp_tool` it called a write tool on the session's MCP server, and the file was written. `inheritMcp: false` took `call_mcp_tool` away and nothing was written; `excludeDefaultComponents: true` changed nothing. `manage_task` listed no task. The threat model line and `docs/install.md` now say so; PACT-348 adds the control. | probe |
| `agy-no-search` | Holds: `find_by_name` and `grep_search` are accepted and don't arrive. | probe |
| `agy-unknown-tool` | Holds, and no longer hangs: the subagent fails to start with `unknown component: tool "…" not found in registry`. The docs still say it may hang. | probe |
| `agy-model-aliases` | Holds. A full slug (`gemini-4-hydrogen-low`) in `model` made the agent `not found or not allowed to be invoked`. The subagents page lists `inherit`, `flash` and `pro`; the build plugins page adds `flash_lite`. | probe |
| `agy-hook-fails-open` | **Holds; the 1.2.14 probe saw otherwise.** Exit 1, exit 2 with standard error, output that isn't JSON, an unknown `decision`, a hook that can't start and a 3-second time-out each let the call run; `deny` with exit 0 blocked it. The docs agree: only an organization-required hook fails closed. The guard already answers `deny` with exit 0, so nothing changes. | probe |
| `agy-hook-ask` | Holds. `force_ask` was refused as a question headless mode can't show; `ask` in auto mode let the call run with nobody asked. The docs add `auto_approve` and `deny_unless_prior_grant`. | probe |
| `agy-flat-preinvocation` | Holds: the hooks page gives events other than `PreToolUse` and `PostToolUse` a flat list of handlers, and ignores a matcher there. | docs |
| `agy-statusline-split` | **The docs disagree** with the 1.5.28 log: they say the CLI runs the command with `sh -c`, `cmd /c` on Windows. Not settled: in a fresh home, the interactive CLI ran neither a bare nor a quoted command before it was stopped. The install's bare-path form works under either reading. | docs |
| `agy-skill-copies` | Holds: a junctioned skill folder was neither listed nor run when typed; a real folder was both. | probe |
| `agy-explicit-skills` | Holds: with `disable-model-invocation: true` the skill was left out of the model's list, and typed, it ran. | probe |
| `agy-no-install-env` | Holds: no page gives a setting that sets a command's environment; `env` exists only for an MCP server's process. | docs |
| `agy-auto-proceed` | **False as written.** A `deny` rule in the CLI's `settings.json` held in default mode, in auto mode and under `--dangerously-skip-permissions` (always-proceed). An `ask` rule held in auto mode and didn't under always-proceed. The threat model line now says so. On Windows a command rule matches the full line, or takes `regex:`. | probe |
| `agy-owner-command` | Holds: asked to read a model-hidden skill's `SKILL.md` and do what it says, the session did. | probe |
| `agy-rules-cap` | Holds: 24,000 bytes a file, and a 20,000-token budget shared by always-on rules. The installed `~/.gemini/AGENTS.md` is 15,477 bytes. | docs |
| `agy-subagents` | Holds: every agent case above started from `~/.gemini/config/agents/<name>.md`. | probe |
| `agy-cleaner` | Holds: the installed `~/.gemini/AGENTS.md` names `cleaner.mjs`, and the guard's `rules.json` holds the cleaner rows. No cleaner run in Antigravity. | docs |
| `agy-no-native-rules` | Holds: Antigravity's rules live in the CLI's `settings.json` or the app's settings, not in a plugin. | docs |
| `agy-no-archive` | **Worded wrong; the capability stays absent.** A person can archive a conversation in the app or the CLI's Agent View (1.6.0), but no tool or command a session can use does, so `finis` says to close the session. | docs |
| `agy-no-hook-trust` | Holds for the hooks file the pact writes: each hook above ran with no trust step. The app blocks a workspace's `.agents/hooks.json` until the folder is trusted. | probe |

## Ids Appendix A missed

- `agy-hook-timeout`: a hook past its `timeout` lets the call run (probe,
  above). The guard sets 15 seconds; the default is 30.
- `agy-auto-sandbox`: in auto mode, the default since 1.5.7, `run_command`
  runs in Antigravity's terminal sandbox. In a fresh home that sandbox refused
  to start `node.exe` from `~/.mise`. The pact's tools run as `node …` in
  Antigravity sessions; whether the owner's own settings let them run there
  was not checked. The lead filed it as its own item; this change leaves it
  alone.

## Record

On PACT-340, by comment:

- The build and its probe summary: `5ab5d323`.
- Test round 1, with the lens reports.

PACT-348 is the `call_mcp_tool` control the lead filed (decision 557).
