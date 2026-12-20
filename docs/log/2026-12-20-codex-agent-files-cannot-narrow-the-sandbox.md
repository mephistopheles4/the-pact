# A Codex agent file can't narrow the sandbox

PACT-336 checked, on 2026-12-20, whether Codex now holds an agent read-only through `sandbox_mode = "read-only"` in its agent file. If it did, the install could write that setting into each lens's Codex agent file, and the tree check would have no job left on Codex. It doesn't, so the claim from the 2026-11-25 research still holds: Codex can't hold an agent to its tools.

- **The live docs.** Codex's subagents page now redirects from `developers.openai.com/codex/subagents` to `learn.chatgpt.com/docs/agent-configuration/subagents`. It says: "Other session settings, including `sandbox_mode`, `approval_policy`, `model_provider`, and `mcp_servers`, don't override the parent configuration when placed in a custom agent file." It also says: "Custom agent instructions can ask an agent to avoid edits, but they don't create a separate read-only sandbox." Subagents "inherit the parent turn's current sandbox and approval settings, including changes made with `/permissions` or `--yolo`".
- **What an agent file can take away.** Only `features.shell_tool`, `apps`, `plugins`, `memories` and `request_permissions_tool`. A Codex agent reads only through its shell, so turning the shell off leaves a lens unable to read.
- **The installed version, codex-cli 0.173.0 on Windows.** A probe ran in a scratch repo outside this tree. The parent ran with `--sandbox workspace-write` and declared a role through `agents.<name>.config_file`, with a layer holding `sandbox_mode = "read-only"` and instructions to write one file. The child took the layer's instructions. Its turn context recorded `sandbox_policy: workspace-write`, and it wrote the file.
- **A first try that proves nothing.** A role in a project's `.codex/agents/` file didn't load, because the project wasn't trusted. It is evidence neither way.

So the tree check keeps its job on Codex. `harnesses/verified.json` cites this log for Codex's `tool-limits` record.

## Record

- PACT-336: the spec, revision 3, section S2, approved as relayed by the lead.
- PACT-338: this log, and the record that cites it.
