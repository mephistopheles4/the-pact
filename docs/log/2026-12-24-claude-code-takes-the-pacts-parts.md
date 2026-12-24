# Claude Code takes the pact's parts

PACT-421. On 2026-12-24, Claude Code 2.1.354 on Windows ran the parts the pact installs into it, and each entry in `harnesses/verified.json` says what was seen.

**How it runs with no sign-in.** In a throwaway home, Claude Code runs with `ANTHROPIC_BASE_URL` set to a local server and a made-up `ANTHROPIC_API_KEY`. The server answers with set replies and keeps each request, so it shows what the model was sent. The pact was applied to that home as the install tests do it, with every tool, command and setting on. Those tests stub the step that sets up the agent identity, so its files were written from the installer's own builders, for a made-up app. Its proxy settings pointed at a dead port, to keep it from reaching anything but the local server.

**What shaped the runs.** The installed auto mode refuses many commands without a sign-in. So the runs for the agents, the variables, the missing script, PowerShell, the hand-off and the status line used the default permission mode and allowed the tools they needed. Before each interactive run, the first-start questions were answered in the home's settings: onboarding, trust in the folder and the made-up key.

## What was seen

- **`agents`.** Each of the nine agents ran with the model and effort in its file. Eight of them name the main session's own model, so only `scout`, on another one, shows that the file sets the model. The main session's effort was higher than any of theirs. The eight with a `tools` list got only those tools. `behaviour-lens`, which has `disallowedTools`, lost `Write`, `Edit`, `NotebookEdit` and `Agent`, which the main session had.
- **`commands`.** The model was told of `pact:augur` and `pact:banish` alone, the two without `disable-model-invocation`. `/pact:winnow`, given as the prompt with `-p`, still loaded, with its argument.
- **`guard`.** The hook refused `git branch -D` in Bash and in PowerShell, with the rule's reason, and let `git status` run. The PowerShell tool was switched on for that run with `CLAUDE_CODE_USE_POWERSHELL_TOOL=1`; without it, this session had no such tool. With hooks turned off, in Bash, deny rules still refused `git branch -D` and `op.exe`, and an ask rule held `cleaner.mjs remove --override` for a yes. With the launcher or the guard's script missing, the hook blocked the call.
- **`hand-off`.** Past the line the nudge came after a tool call, and the session wrote its file. At the installed window of 400,000 tokens Claude Code compacted by itself. The request for the summary held the `PreCompact` text, and the file came back afterwards, its standing yeses first. The `Stop` hook ran at the end of the turn.
- **`status-line` and `usage`.** In the interactive screen, with a made-up account token and usage figures sent by the server, the status line's command wrote both figures to `~/.pact/usage/claude.json`. The usage hook then put its note into the model's context.
- **`github-app`.** All ten variables reached the shell as the install wrote them. The two token variables the parent held came through empty.
- **`auto-mode`.** A session started in auto mode, in the interactive screen and with `-p`. No question about auto mode came first.

## Limits

- **Auto mode's safety check did not run** without a real sign-in: Claude Code refused each command that needed it. That check is on PACT-435.
- **`skipAutoPermissionPrompt` made no difference here.** With it set to `false`, the session also started in auto mode with no question, but in a home that had already run in auto mode. A first start in a new home was not seen.

## Not tried

- Real token counts: the nudge and the compaction came from the stand-in's.
- The deny and ask rules for PowerShell and for the terminal tool, with hooks off.
- A live GitHub call, which is on PACT-435 for Codex.
- macOS and Linux.

## Not written

**`allow-rules`.** The pact needs none in Claude Code. Codex and Antigravity get theirs to let named commands out of a sandbox, and the pact turns on no sandbox in Claude Code. An allow rule there would only skip auto mode's check.

## Record

- PACT-421, its comment "What was run in Claude Code".
- PACT-435: what is left for a real sign-in.
