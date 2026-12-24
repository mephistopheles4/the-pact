# Codex takes the pact's parts

PACT-422. On 2026-12-24, codex-cli 0.173.0 on Windows ran the parts the pact installs into Codex, and each entry in `harnesses/verified.json` says what was seen. The pact was applied to a throwaway home as the install tests do it, with every tool, command and setting on. Codex ran there with its own `CODEX_HOME`, no sign-in and a stand-in model: a local server that answers with set replies and keeps each request, so it shows what the model was sent.

The install tests stub the step that sets up the agent identity, so its files were written from the installer's own builders, for a made-up app. The sandbox was Windows' `unelevated` one, and every session was `codex exec`.

## What was seen

- **`agents`.** Each of the nine agents ran with the model and effort in its file. The main session was given the `request_permissions` tool, a memory summary and a plugin's skill for the test, and none of the nine had any of them. A copy of an agent without its `features` block had all three, so the block is what takes them away.
- **`commands`.** The linked skills were listed, except those whose `agents/openai.yaml` sets `allow_implicit_invocation: false`. `$name` loaded a copy of one of those under a name of its own. `$pact-winnow` itself loaded nothing: two skills had that name, the test project's and the real profile's, and whether that is the cause was not settled. Codex ignores `disable-model-invocation`: a skill with that header alone was listed, so the YAML file does the work there.
- **`guard`.** The installed entry refused `git branch -D` with the rule's reason and let `git status` run. It also blocked the call with its launcher missing, with its script missing, and when the agent identity's files were not as the install wrote them.
- **`usage`.** With the 5-hour figure at 92% and the weekly one at 96%, the note reached the model after a tool call and with a new prompt. With a fixed reset time it came once in a turn of four tool calls. When the stand-in moved the reset time by about two seconds a reply, it came after each call, since the hook takes a new reset time as a new window. Codex's real reset times do move: in 18 of 46 real session files on one PC they changed by 1 to 5 seconds from one reading to the next. PACT-442 fixes the hook.
- **`hand-off`.** The nudge came past the line, and the sandboxed session wrote its hand-off file to `~/.pact/handoffs`. After a compaction, forced with a low `model_auto_compact_token_limit`, the file came back into context, its standing yeses first.
- **`allow-rules`.** In the `workspace-write` sandbox, `git fetch`, the cleaner's `show` and the app's `gh` form ran outside it. `codex exec` never asks for approval, so this doesn't show that a session that can ask would not. Commands beside them that no rule names were refused the same folders.
- **`github-app`.** All ten variables reached the shell as the install wrote them. The two token variables the parent held came through empty, and PowerShell started with `-NoProfile`.

## Limits

- **One tool call late.** Codex writes a reply's token and quota figures to its session file after that reply's tool output. A nudge or a usage note after a tool call therefore reads the figures of the reply before.
- **Skills come from the real profile.** On Windows, Codex finds `~/.agents/skills` through the account's profile folder, whatever `HOME` and `USERPROFILE` say. The throwaway skills were linked into the test project instead. Codex also listed the skills in the real folder; the probes wrote nothing there.

## Not tried

- Trust was bypassed with `--dangerously-bypass-hook-trust`, so approving a hook in `/hooks` was not run.
- `gh` was a stand-in that wrote a file. `git push` and `git pull`, which share a rule with `git fetch`, were not run.
- `features.apps` and a live GitHub call need a real sign-in, so neither was seen.
- macOS and Linux.

## Not written

- **`status-line`.** Codex's `tui.status_line` takes only the names of its built-in items, and `status_line_provider` takes an MCP tool. No key takes a command. The pact needs none, because the usage hook reads the figures from the session file.
- **`auto-mode`.** Codex has no limit against it: `approval_policy` and `approvals_reviewer = "auto_review"` do it. What building it takes is on PACT-422.
- **Project installs.** Codex did not load a Markdown file from a project's `.codex/rules/`. It did load the project's `AGENTS.md`, and, in a trusted project, `developer_instructions` from `.codex/config.toml`. What building one takes is on PACT-443.

## Record

- PACT-422, its comment "What was run in Codex": the runs and the two plans.
- PACT-442: the usage note that repeats.
- PACT-443: project installs for Codex and Antigravity.
