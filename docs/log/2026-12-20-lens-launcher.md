# The lens launcher: each Codex lens runs as its own read-only Codex session

PACT-352, ticket T1 of PACT-344. On Codex, a lens ran as a subagent of the session it reviews, so it held that session's write access, its MCP servers and its rules. The owner said this is bad. This change adds `pact/tools/lens-run.mjs`, which runs one lens or `scout` as a separate `codex exec` with the sandbox set to read-only. Nothing calls it yet: T2 installs it with Codex, and T3 moves the pact text onto it.

- **The run.** `node lens-run.mjs <agent> <input-dir>` reads the rendered agent file from `~/.codex/agents/`. It copies the inputs into a private run folder under `~/.pact/lens-runs/`, then starts `codex exec` with `--sandbox read-only`, `--ephemeral`, `--ignore-rules`, `--ignore-user-config`, `--disable apps`, `--disable plugins`, `--json` and `approval_policy="never"`. The lens reads the work tree through `-C`. The report is the last agent message, printed between marker lines. The run folder is deleted in every outcome.
- **What it carries.** `--ignore-user-config` drops the owner's settings, so the launcher carries back only these four:
  - `[windows] sandbox`, which is required on Windows;
  - `model_provider`, where anything but `openai` refuses;
  - `shell_environment_policy`, carried whole;
  - `web_search`: `disabled` for every agent except `adversarial-lens`, which gets the owner's value.
- **The bounds.** The input folder must sit directly under the OS temp folder, and outside the work tree. Only regular files are copied, 16 MiB at most. Every program is found by `findProgram`, never in the working folder. A run is cut off after 30 minutes, and its whole process tree is ended.
- **Refusals.** Each refusal's `NEXT:` says to report the lens pass as unable to run, and never to fall back to a subagent. Before any start, it refuses:
  - `NODE_OPTIONS` set;
  - Codex older than 0.173.0;
  - a Linux host whose user-namespace restriction is on, with no `bwrap-userns-restrict` AppArmor profile, where Codex's sandbox can't start.
- **Opt-in for now.** The launcher is registered with the other pact tools, which are all opt-in. T2 makes the install put it in place whenever Codex is a harness (the lead's decision 588).
- **Left to probe.** Which profile names Ubuntu's `bwrap-userns-restrict` file loads under is taken from memory. The launcher accepts `bwrap-userns-restrict`, `unpriv_bwrap` or `bwrap`, or the profile file when the kernel's list can't be read. T3's Linux probe confirms it.
