# The Antigravity status line names its script without quotes

**2026-12-10.** PACT-264. The owner asked for the fix through the lead.

## What changed

- On Windows, Antigravity CLI 1.5.28 showed a status line error: it splits the status line command on spaces and runs it with no shell, so the quotes around the script path reached node, which looked for a module named `"C:/…/usage-pause.mjs"` under the workspace.
- The install now writes the Antigravity line as `node <path> snapshot antigravity`, the path bare, on every OS. A path holding a space or any character outside letters, digits and `_ . / : ~ + -` gets no status line, with the existing `unsafe-path` warning.
- A line an older install wrote, path quoted, is still read as the pact's, so the next install updates it with no drift refusal.
- Claude Code's status line and the hooks files keep the quoted path; they run through a shell.
- The usage-install test runs the written line the way the CLI does, split on spaces with no shell, on all three CI OSes.

## Left open

- A home folder whose path holds a space, or any character outside ASCII letters, digits and `_ . / : ~ + -` (a non-ASCII name such as José), gets no Antigravity status line. A wrapper like the guard's `cmd` launcher could cover it if it comes up.
