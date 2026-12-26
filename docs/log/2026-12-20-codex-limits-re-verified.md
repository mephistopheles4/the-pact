# The Codex limits, re-verified

PACT-339 re-checked, on 2026-12-20, every Codex claim in Appendix A of the PACT-336 spec. Each was checked against Codex's current docs, the source at `rust-v0.173.0`, and the installed codex-cli 0.173.0 on Windows. Codex's docs pages now redirect from `developers.openai.com/codex/` to `learn.chatgpt.com/docs/`. Probes ran in a scratch repo outside this tree, with a scratch `CODEX_HOME` and no model call, so nothing touched the live `~/.codex`. Probes that needed a session were not run. Those claims rest on the source.

`harnesses/verified.json` keeps one record per capability, so ten of these ids have a record there, and each cites this log. The rest have no record, and this log is where their result lives.

## Probes

- **`codex debug prompt-input`** renders what the model sees, with no model call. A 40 KB project `AGENTS.md` was cut at about 32 KiB. A global `AGENTS.md` loaded whole at 20 KB, 40 KB and 200 KB, and a 20 KB global file left a 20 KB project file whole. A skill whose `agents/openai.yaml` sets `allow_implicit_invocation: false` was left out of the model's list. A skill folder linked into the skills folder by a junction was listed.
- **`codex sandbox`**, the Windows sandbox at `unelevated`, read-only. A write in the working folder failed with `EPERM`. `git ls-remote` and `curl` to the internet failed, through the sandbox's proxy at `127.0.0.1`. A server on the host's loopback answered. With `elevated`, the sandbox couldn't start a process (Windows error 2), and a `workspace-write` run hung and was stopped. Neither is evidence.
- **The cleaner.** `cleaner.mjs show` gave `RESULT: shown 0` with a home that has no `.claude` folder. Inside the read-only sandbox it gave `RESULT: unavailable`, because `show` writes its show list to `~/.pact-cleaner-show-<id>.txt`, outside any folder the sandbox lets it write.

## Each id

| Id | Result | Settled by |
| -- | -- | -- |
| `codex-agent-sandbox` | Holds. Carried from the 2026-12-20 probe. | [the probe's log](2026-12-20-codex-agent-files-cannot-narrow-the-sandbox.md) |
| `codex-no-tool-list` | Holds. An agent file takes tools away only by turning off `features.shell_tool`, `apps`, `plugins`, `memories` or `request_permissions_tool`; `tools` is dropped with no warning. | source, `core/src/agent/role.rs` |
| `codex-agent-features` | Holds. The file sets instructions, model, effort, summary, verbosity, personality, service tier, skills (off only) and those five features (off only). Sandbox and approval are copied from the parent turn. | source, `role.rs`, `core/src/agent/child_config.rs` |
| `codex-hook-no-ask` | Holds. The schema takes `ask`, and Codex parses it as "unsupported" and lets the call run. A bare `allow` with no rewritten input does the same. | source, `hooks/src/engine/output_parser.rs`; hooks docs: "parsed but not supported yet" |
| `codex-hook-trust` | Holds. A hook runs only when its hash is trusted or managed. Only the interactive TUI warns about one waiting for review; `codex exec` skips it silently. `--dangerously-bypass-hook-trust` now exists. | source, `hooks/src/engine/discovery.rs` |
| `codex-hook-exit-windows` | Holds for the exit code: exit 2 with a reason on stderr blocks, and exit 2 with empty stderr lets the call run. On Windows, Codex runs a hook's command through `%COMSPEC% /C`. The claim that only the `cmd /d /c call` form blocks is carried from the [2026-11-25 probe](older.md#codex-skill-links-the-windows-guard-and-the-probe), which nothing here contradicts. | source, `hooks/src/events/pre_tool_use.rs`, `command_runner.rs` |
| `codex-quota-transcript` | Holds. Hook input carries `transcript_path` and no quota figures. `PostModelRequest` carries token counts for one request, which are not quota. | source, `hooks/src/schema.rs` |
| `codex-sandbox-gaps` | Holds, and widens. `codex exec` sets approval to `never`, but its sandbox still holds. Only full access or the bypass flag drops it. Windows `unelevated` reaches the host's loopback (probe), while `elevated` adds firewall rules against it. New: a command an execpolicy `allow` rule matches runs outside the sandbox, and MCP servers run outside it too. | probe; source, `exec/src/lib.rs`, `core/src/exec_policy.rs`; Windows sandbox docs |
| `codex-git-network` | Holds as the pact uses it. Codex gives git no network of its own (probe), and nothing in the source special-cases git. git's push, fetch and pull run outside the sandbox through the `allow` rules the install writes while agent-identity is on. | probe; source, `exec_policy.rs` |
| `codex-login-shell` | Holds, more narrowly. Shells are login shells unless `allow_login_shell = false`. On macOS and Linux, Codex's shell snapshot, on by default, re-exports the policy's set values after the profile, so those win. On Windows, which takes no snapshot, or with snapshots off, the profile runs after the policy and can override it. | source, `core/src/tools/runtimes/mod.rs`, `unified_exec.rs` |
| `codex-pwsh-dashdash` | Not settled. The source holds nothing on how PowerShell takes a bare `--`. The 2026-12-19 log's run stands as the evidence. | [2026-12-19 log](2026-12-19-codex-runs-the-gh-form-on-windows.md) |
| `codex-mcp-inherit` | Holds. A role never replaces the parent's authority, and an agent file has no MCP key. | source, `role.rs`; subagents docs |
| `codex-typed-line` | Holds. A line written into a running shell (`write_stdin`) fires no `PreToolUse`. | source, `unified_exec/write_stdin.rs`; hooks docs |
| `codex-workspace-hooks` | Holds. Project hooks load from `.codex/hooks.json` or `[hooks]` in `.codex/config.toml`, and only in trusted projects. | hooks docs; source, `exec_policy.rs` |
| `codex-no-compact-event` | **False.** Codex has `PreCompact` and `PostCompact` hook events, among 14. The [2026-11-25 research](../research/2026-11-25-harness-formats.md), which listed `PreCompact`, was right. The pact still installs no compaction hook for Codex; `docs/install.md` now says so without implying the event is missing. | source, `protocol/src/protocol.rs` `HookEventName`; hooks docs |
| `codex-rules-cap` | **False.** The 32 KiB budget (`project_doc_max_bytes`) covers project files only. The global `~/.codex/AGENTS.md`, where the pact's rules go, loads whole and takes none of it. The install's `rules-cap` refusal at 32,768 bytes, and its warning above half, treat the budget as shared. Loosening that bound is a spec change, so it is a follow-up, PACT-349. | probe; source, `core/src/agents_md_manager.rs`: "The limit applies only to project files." The docs' "combined size" wording disagrees. |
| `codex-subagents` | Holds. A custom agent in `~/.codex/agents/*.toml` takes its model and effort. The `multi_agent` flag is now marked deprecated (still on), and `multi_agent_v2` is stable but off. | source, `role.rs`, `features/src/lib.rs`; `codex features list` |
| `codex-cleaner` | Holds outside the sandbox, as before: `show` needs no `.claude` folder (probe). New: inside Codex's sandbox, `show` is unavailable, because it writes its show list to the home folder. A Codex session needs to run the cleaner outside the sandbox, with Codex's approval. This is a follow-up, PACT-350. | probe |
| `codex-explicit-skills` | Holds. The skill is hidden from the model's list (probe), and `$name` still loads it. | probe; source, `ext/skills/src/provider/executor.rs`; skills docs |
| `codex-no-native-rules` | Holds. The guard's rules go in a hook. Codex's `.rules` files are still marked experimental. They load from `rules/` under `~/.codex` and, in a trusted project, `.codex`, with four decisions: `allow`, `prompt`, `prompt-user` and `forbidden`. | rules docs; source, `execpolicy-rules/src/decision.rs` |
| `codex-no-archive` | Holds for the pact, with a change underneath. The CLI has had `codex archive <SESSION>` since `rust-v0.136.0`, and a shell gets the session's id in `CODEX_THREAD_ID`. Whether a live session can archive itself is unconfirmed, so `archive` stays absent. Noted, not filed. | source, `cli/src/main.rs`, `core/src/exec_env.rs`; `codex archive --help` |
| `codex-no-skill-copies` | Holds. A linked skill folder is followed in the user and project skill folders (probe, a Windows junction). The install links into `~/.agents/skills`, which Codex scans. `$CODEX_HOME/skills` is now marked deprecated in the source, and the pact doesn't use it. | probe; source, `ext/skills/src/loader/host.rs`, `host_roots.rs` |

## Ids Appendix A missed

| Id | Result | Settled by |
| -- | -- | -- |
| `codex-hook-timeout` | A Codex hook's default timeout is 600 s. The install writes `timeout: 15` into each Codex entry, so the pact's "past 15 seconds" holds for its own hooks. A hook past its timeout lets the call through. | source, `discovery.rs`, `pre_tool_use.rs`; `gate/install-core.mjs` |
| `codex-hook-on-failure` | A handler can set `onFailure: "block"`, which the docs don't mention, so a failed or timed-out hook blocks the call. The guard doesn't set it. Using it would be hardening that the threat model doesn't ask for, so it is noted, not built. | source, `hooks/src/engine/mod.rs` |
| `codex-allow-rule-unsandboxed` | A command an `allow` rule matches runs outside the sandbox with no prompt. The install's agent-identity rules text already says so. | source, `exec_policy.rs`; rules docs |

## Record

- PACT-339, its comment "Build: draft PR #937": the plan, the probe records and every id's result.
- PACT-339, its comment "Test round 1 on #937": the standards pair's reports, word for word.
- PACT-349 and PACT-350: the two follow-ups it filed.
- PACT-336: the spec, revision 3, Appendix A.
