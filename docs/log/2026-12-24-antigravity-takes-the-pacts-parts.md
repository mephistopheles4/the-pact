# 2026-12-24: Antigravity's skills are linked on Windows, and its parts are tried in the real app (`PACT-398`, `PACT-423`)

Antigravity 1.6.2 fixed the bug that made the pact copy its skills there, so on Windows the install links them again, as it does for Codex.

- **Links on Windows, copies elsewhere.** The 1.6.2 release note names Windows and directory junctions. The 1.6.1 note on symlinked skills names no system, and no one has tried a linked skill folder on macOS or Linux. Antigravity's capability is now `skill-copies-posix`; `skill-copies`, copies on every system, stays for a harness of your own.
- **A copied folder becomes a link** at the next install on Windows, if it holds nothing but the pact's unchanged files. A folder that holds anything else stays a copy, and a changed file is drift, as before. If the link can't be made, the folder is copied again.
- **An older pact keeps the link.** The installer code from the commit before this change (`605e91e5`), run over a linked home, left the recorded link in place.
- **Undoing the apply by hand** has one more step: take the link out before you copy the old files back, or they land in `~/.pact/skills/`.
- **The status line's path goes in quotes on Windows,** so a home path with a space gets a status line there. The 1.6.2 release note says quoted commands work on Windows. On macOS and Linux the path stays bare.
- **One form of allow rule.** `~/.gemini/config/config.json` gets the same `command(regex:^...$)` rules as the CLI's `settings.json`, on every system; only Windows was tried. Antigravity refused the older `command(unsandboxed(regex:^...$))` form, which its 1.2.2 release note calls deprecated. The next install replaces the old rules. The old form had no effect in `config.json`, so the poster, gh and git rules there now take the prompt away wherever Antigravity reads that file.
- **Taking Antigravity out of the pact** now takes its gh and git rules out of both files, as turning `agent-identity` off does.
- **The record holds a form for each system.** A part that is written differently on Windows gives both forms in `harnesses/verified.json`, and the parts test holds each system to its own. CI's Windows job caught the record holding one form for the skill folders.
- **Antigravity 1.6.2** is now the oldest version the pact supports.

## Probes

agy 1.6.4 on Windows 11, headless (`agy -p`) on `gemini-4-hydrogen-low`, in a fresh throwaway home (`USERPROFILE` and `HOME`) and a scratch project, started from a plain terminal. No credential was copied. The hook entries and skill folders came from the install's own builders, not from a full install, and the guard was not in that home.

| Part | Result |
| --- | --- |
| A skill folder linked by a junction | Listed, read through the link, and used |
| A skill with `disable-model-invocation: true` and `agents/openai.yaml` | Not listed; ran when typed |
| A skill with `agents/openai.yaml` alone | Still listed, so that file does nothing in Antigravity |
| The usage hook | Its note, with a made-up 83% weekly figure, reached the model once |
| The hand-off hook | The nudge reached the model past the window's line. After `/compact`, the hook put the hand-off file back into context, and the model answered from it without reading a file |
| The status line's command, its path bare, quoted, and quoted with a space | The script ran each time and wrote the usage figures |
| In default mode, the installed poster and git rules, in `config.json` alone and in the CLI's `settings.json` alone | A stand-in poster and a fetch from a local folder ran with no prompt; a command with no rule was refused |
| In default mode, a `command(unsandboxed(regex:^...$))` rule in `config.json` | Refused |
| In auto mode, five commands, four with an allow rule and one without | Each started and failed in the sandbox, with or without a rule. Four wrote with `git config` to files outside the project, which the sandbox denied. The poster line failed on the version manager's stand-in for Node (mise's `shims\node.exe`), which the install's read grant for Node's folder doesn't cover ([PACT-351](2026-12-21-antigravity-auto-sandbox.md)). Not tried on an installed machine |
| The mode of a fresh home | Auto, so the install sets none |

The status line was tried in the CLI's normal screen, the rest headless.

## Not checked

- agy on macOS and Linux: `PACT-459`.
- Antigravity's app and editor.
- The pact's tools in auto mode's sandbox on an installed machine: `PACT-351`.
- A push, fetch or pull with an allow rule in auto mode. The threat model still counts them as running outside the sandbox.
- The gh allow rule. It has the poster rule's form, and running it would reach for the real gh-app-auth.
- A session writing its own hand-off file: the probe told it not to.

## Record

- Issues: `PACT-398` and `PACT-423`. The probe list is a comment on `PACT-423`.
- On `PACT-398`: the spec with its claims, a comment for each of the two Test rounds, and the reviews' reports as attached files.
