# The gate's tests need PowerShell only on Windows

No script in this repo is a PowerShell script, and the full suite passes on a Linux or macOS machine without PowerShell. On Windows a few tests start it, because it is what they test.

- **On Linux, a run shows it.** The Linux image in `gates/tests/fixtures/linux/` is plain Node 24, and its `run.sh` refuses to run where `pwsh` is found.
- **On Windows, some tests start a PowerShell:**
  - the guard hook's tests run the hook under each shell a harness may use there, Windows PowerShell and PowerShell 7 among them. One of them fails, by name, where PowerShell 7 (`pwsh.exe`) is missing;
  - one of the cleaner's tests uses PowerShell 7 to plant a junction;
  - the usage hook's and the key store's tests use Windows PowerShell, which every Windows has.
- **A documented command is run in its POSIX form or read as text.** Docs and rules give a PowerShell form beside it, since a session on Windows copies that one. `taught-commands.test.mjs` holds the poster's taught commands in both forms, as text.
- **No standing test keeps PowerShell scripts out.** The owner chose not to add one. Review, or the next Linux run, would catch a script the suite needs.

## Why

- **One fewer tool to install.** PowerShell 7 was once needed on every system, for a handful of tests. A contributor on Linux or macOS needed it for nothing else.
- **A check that skips where its tool is missing can go unrun.** A case that runs everywhere, through a shell every supported machine has, keeps running.
- **A hook runs under the shell its harness picks.** On Windows that can be PowerShell, so only a run under it shows that the hook's answer gets through.

## The accepted cost

Where a PowerShell form is held only as text, nothing proves that PowerShell reads the line as intended.

## How this was decided

- **2026-10-10**, the owner in `tickets-53`'s chat: "A, I think we should have zero PowerShell left", folded into mephistopheles4/the-pact#210, and built there. The skill-flag check moved from PowerShell to Node, and was dropped later.
- **2026-12-23.** PACT-406 rewrote the page to say what holds. The title used to say the tests never need PowerShell, which the Windows tests of the guard hook and the cleaner had made untrue. The file is renamed to match.
