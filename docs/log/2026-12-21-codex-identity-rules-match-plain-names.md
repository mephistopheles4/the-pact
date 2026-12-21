# 2026-12-21: Codex's identity rules match git and gh by plain name (`PACT-362`)

Hardening of `~/.codex/rules/pact-identity.rules`, the file the install writes for Codex while `agent-identity` is on.

- **What changed.** The file now has a `host_executable` line with an empty path list for `git` and one for `gh`. The rules match the plain names, which are the forms the pact's rules tell a session to use.
- **Why no path is named.** The cleaner's file names one Node by its path. Here an empty list does the job, and nothing goes stale when an upgrade moves git or gh.
- **What it means for your own Codex rules.** The lines hold for every Codex rule on `git` and `gh`. A rule of yours that must cover a call by full path, a `forbidden` one included, needs that path in its pattern.
- **Not tested:** a real Codex session, on any OS. `codex execpolicy check` on codex-cli 0.173.0, on Windows, still allowed the app's gh form and git's push and pull by plain name.

## Record

- Issue: `PACT-362`.
