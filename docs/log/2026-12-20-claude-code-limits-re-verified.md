# Claude Code's limits, re-checked on 2.1.345

**2026-12-20.** PACT-341, ticket T5 of PACT-336: every Claude Code claim the
pact relies on, as listed in Appendix A of the PACT-336 spec (revision 3), checked against the current docs and the installed Claude Code.
`harnesses/verified.json` cites this log for each Claude Code record.

## How

Claude Code 2.1.345 on Windows 11. A throwaway `CLAUDE_CONFIG_DIR` answers
"Not logged in", and `--bare` takes only an API key, so a run there would need
a credential copied in; no such run was made. The one probe ran from this
session: `scout`, whose file lists `Read`, `Glob` and `Grep`, was started once
in the foreground and once in the background and asked to list its tools. Docs
read the same day at code.claude.com: hooks, sub-agents, agent teams, settings,
permissions, permission modes, skills, memory, Claude Code on the web,
desktop and agent view. The two `source` rows read `harnesses/known.json`,
whose Claude Code entry has a `commands` folder and no `skills`. Cloud
sessions were not run.

## Results, by Appendix A id

| Id | Result | How |
| --- | --- | --- |
| `claude-skill-invocation-off` | Holds: `disable-model-invocation: true` keeps Claude from loading the skill, and `/name` still runs it. A `user-invocable: false` field now does the opposite. | docs |
| `claude-archive` | Holds: a session can be archived from the web and desktop sidebars, and in the desktop app Claude can archive another session. | docs |
| `claude-subagent-tools` | Holds: `scout` got `Read`, `Glob`, `Grep` and `SubagentHandback`, its report's channel, in the foreground and the background alike. The docs say a background subagent keeps `SendMessage` and `TaskStop`; a `tools` list leaves them out. | probe |
| `claude-claude-md-only` | **False as written.** Claude Code reads `AGENTS.md` when no `CLAUDE.md` is found in the working folder or above it. The repo's `CLAUDE.md` keeps its `@AGENTS.md` import, which the docs advise; its comment now says why, and `/pact:inscribe` (`pact/commands/inscribe.md`) now gives the same reason for the import it adds. | docs |
| `claude-cloud-dotclaude` | Holds: a cloud session doesn't read `~/.claude`; the clone's `.claude/` settings, hooks and agents load. | docs |
| `claude-agent-model-override` | Holds: the per-call `model` comes first, then the agent file's `model`. | docs |
| `claude-auto-mode-gaps` | Holds: `bypassPermissions` is a mode of its own, and a call a mod approves can skip the classifier. Auto mode also ignores a hook's `allow` from a skill, command or subagent. | docs |
| `all-hook-timeout` | Holds on all three. Claude Code: a timed-out `PreToolUse` hook doesn't block the call; the default timeout is 600 seconds and the install writes 15. Hooks now take `"onFailure": "block"`, which would block instead. Codex and Antigravity: [their](2026-12-20-codex-limits-re-verified.md) [re-check logs](2026-12-20-antigravity-limits-re-verified.md). | docs |
| `claude-tool-limits` | Holds: the `tools` list held in the probe above. | probe |
| `claude-subagents` | Holds: the probe started a lens-shaped agent from its file. | probe |
| `claude-cleaner` | Holds: `claude stop <id>` ends a background session. The docs call the files under `~/.claude/jobs/`, which the cleaner reads, "not a stable interface" and point to `claude agents --json`. | docs |
| `claude-native-rules` | Holds, and more: rules go deny, then ask, then allow, and no mode, `bypassPermissions` included, auto-approves an explicit ask rule. | docs |
| `claude-settings-env` | Holds: `env` in a settings file is an ordinary key and applies to the session. | docs |
| `claude-no-hook-ask` | **False in part.** A hook's `ask` sends the call to the prompt, but the docs don't say whether `bypassPermissions` skips it; the pact said it did. It never skips a settings ask rule. `docs/cleaner.md` drops the old claim; `docs/install.md` and the threat model say a settings ask rule holds and a hook's `ask` is unsettled. | docs |
| `claude-no-hook-trust` | Holds for hooks in settings files. A project subagent's frontmatter hooks wait for the workspace trust dialog. | docs |
| `claude-no-explicit-skills` | Holds: the pact gives Claude Code commands (`~/.claude/commands`), not skill folders. | source |
| `claude-no-skill-copies` | Holds, for the same reason. | source |

## Ids Appendix A missed

- `claude-hook-on-failure`: a hook can be set to block on failure or time-out
  (`"onFailure": "block"`). The guard doesn't set it, so a guard that fails or
  runs past 15 seconds lets the call through. PACT-356 is to set it.
- `claude-jobs-unstable`: the docs name `claude agents --json` as the way to
  read session state, not the files under `~/.claude/jobs/`, which the cleaner
  reads. PACT-357 is to move the cleaner to it.

## Record

On PACT-341, by comment:

- The build and its summary.
- The test rounds, with the lens reports.
