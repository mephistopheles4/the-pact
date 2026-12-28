# The install blanks other programs' git settings

PACT-507. The ChatGPT app starts Codex with git settings of its own in the environment, for its Codex sites. The guard refused any such setting by name, so with `agent-identity` on, a chat in the app could run no command at all, and the install the refusal named couldn't help.

- **Two more empty keys.** The install now writes `GIT_CONFIG_COUNT` and `GIT_CONFIG_PARAMETERS`, empty, for Claude Code and Codex. Git in the agent's shells then reads no setting another program put there, whoever it was, so there is no list of allowed settings to keep.
- **The guard checks them like the other empty keys.** In Codex it reads the config table, which is what the shell gets, and no longer what Codex itself inherited. In Claude Code either key with a value is still refused.
- **`GIT_CONFIG_SYSTEM` has its own way out,** since no install clears it.
- **The install starts with the two keys empty.** It refused them even empty, which would have kept every agent session from running it.
- **What it gives up:** pushing to a Codex site from a chat's shell, the guard's look at these two variables in what Codex inherited, and any protective git setting another program adds this way, such as those in Claude Desktop's built-in terminal.

**The probe, 28 December 2026.** Codex 0.180.0-alpha.5.1 from npm, the version inside the app, in a Linux container with no network, a made-up home and a scripted stand-in for the model that asked for one shell command. Codex was started with one git setting in each variable. With no table, the shell held both values and git listed both settings. With the two empty keys in `[shell_environment_policy.set]`, the shell held both empty and git listed neither. The result was the same with `unified_exec` on and off. Windows, and the app itself, wait for the try after the install.

**Rolling back:** [Roll back to an older version](../install.md#roll-back-to-an-older-version) has the step to take first.

## Record

- PACT-507: the spec, its approval, Design round 1 and the Test record.
