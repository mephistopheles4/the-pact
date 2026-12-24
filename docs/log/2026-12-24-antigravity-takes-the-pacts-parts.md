# 2026-12-24: Antigravity's skills are linked on Windows, and its parts are tried in the real app (`PACT-398`, `PACT-423`)

Antigravity 1.6.2 fixed the bug that made the pact copy its skills there, so on Windows the install links them again, as it does for Codex.

- **Links on Windows, copies elsewhere.** The 1.6.2 release note names Windows and directory junctions. The 1.6.1 note on symlinked skills names no system, and no one has tried a linked skill folder on macOS or Linux. Antigravity's capability is now `skill-copies-posix`; `skill-copies`, copies on every system, stays for a harness of your own.
- **A copied folder becomes a link** at the next install on Windows, if it holds nothing but the pact's unchanged files. A folder that holds anything else stays a copy, and a changed file is drift, as before. If the link can't be made, the folder is copied again.
- **An older pact keeps the link.** Its install finds the recorded link in place and leaves it.
- **Undoing the apply by hand** has one more step: take the link out before you copy the old files back, or they land in `~/.pact/skills/`.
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

## Not checked

- agy on macOS and Linux, and Antigravity's app and editor.
- A session writing its own hand-off file: the probe told it not to.

## Record

- Issues: `PACT-398` and `PACT-423`. The probe list is a comment on `PACT-423`.
