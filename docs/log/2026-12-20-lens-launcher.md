# The lens launcher: each Codex lens runs as its own read-only Codex session

PACT-352, ticket T1 of PACT-344. On Codex, a lens ran as a subagent of the session it reviews, so it held that session's write access, its MCP servers and its rules. The owner said this is bad. This change adds `pact/tools/lens-run.mjs`, which runs one lens or `scout` as a separate `codex exec` with the sandbox set to read-only. Nothing calls it yet: T2 installs it with Codex, and T3 moves the pact text onto it.

- **Why a wrapper, and why a small one.** Started from inside a Codex session, `codex exec` needs an allow rule, and an allowed command runs outside the session's sandbox. An allow rule on the plain command's prefix would let the session add `--dangerously-bypass-approvals-and-sandbox` after it. So the rule names this script, which takes no flag of the caller's. Everything else `codex exec` does on its own. The first build was 665 lines with a 385-line test. Under the keep-ours test (decisions 598 and 599) it is 137 lines with a 111-line test.
- **The run.** `node lens-run.mjs <agent> <input-dir>` reads the rendered agent file from `~/.codex/agents/` and starts `codex exec` with `--sandbox read-only`, `--ephemeral`, `--ignore-rules`, `--ignore-user-config`, `--disable apps`, `--disable plugins` and `approval_policy="never"`. Apps, plugins and MCP servers run outside the sandbox, which is why they're off. The instructions and the input files' paths go on stdin, and Codex's final message is printed.
- **What it carries.** Only `[windows] sandbox`, which Windows needs for read-only and which `--ignore-user-config` drops. Web search is `live` for `adversarial-lens` and `disabled` for every other agent.
- **The pinned Codex.** A session can set `PATH` before the allowed command, so the launcher never looks Codex up. It runs only the full path in `~/.pact/lens-run.json`, which the install writes (T2), and refuses without one. It also refuses `NODE_OPTIONS`, and puts the node running it first on Codex's `PATH`, for Codex's npm shim. The allow rule's own `node` is the same kind of hole, and the owner decides on it with the allow rule.
- **Cut, since `codex exec` or the sandbox already covers it:**
  - the input copy and its bounds, since a read-only sandbox reads the whole disk anyway;
  - JSONL parsing;
  - the version check;
  - the Ubuntu check, which moves to T2's install warning;
  - carrying `shell_environment_policy` and `model_provider`;
  - the process-tree kill, since `spawnSync`'s `timeout` ends Codex at 30 minutes.
- **Opt-in for now.** The launcher is registered with the other pact tools, which are all opt-in. T2 makes the install put it in place whenever Codex is a harness (the lead's decision 588).
- **The allow rule is the owner's.** The install writes none (decision 622). The first time a session runs the launcher, Codex asks, and the owner can allow `node <home>/.pact/tools/lens-run.mjs` there. Because the launcher takes no flag of the caller's, a rule on that prefix stays narrow. A session can still set environment before the allowed command, which is noted on PACT-352.
