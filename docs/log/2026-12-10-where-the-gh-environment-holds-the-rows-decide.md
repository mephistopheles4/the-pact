# Where the gh environment holds, the rows decide

PACT-259, the second ticket of PACT-254. The identity parser sorted each `gh` and `git` call into reads and writes and refused plain writes, even in Claude Code on Windows, where the gh environment already runs them as the app. In the guard audit (GRIM-401) it refused 117 `gh` calls and 58 `git` calls, all harmless: `gh pr create`, `gh extension list`, `gh --version`, chained `git checkout -b … && git commit …`. The owner asked the guard to refuse only commands that change identity or hand out a credential, and let everything else through the wrapper.

- `pact/guard/guard.mjs`: `rules.json`'s `ghEnv` names each provider whose cell holds the gh environment (`{ "claude": true }`), and an older `true` reads as Claude Code alone; any other shape fails the table. For a recorded provider the hook runs no identity parser. The rows and the hook's state checks answer alone, and the state checks now compare `PACT_GH_PROVIDER` with the calling provider and name its harness in their restart step.
- `gate/install-core.mjs`: a new program-anchored row refuses a `gh config` call naming `oauth_token`, which gh reads from the keyring. The install writes `ghEnv` as `{ "claude": true }` where it wrote Claude Code's gh environment.
- `pact/tools/gh-app.mjs`: through the shim, gh's local commands (`--version`, `--help`, `help`, `completion`, `extension list`, `alias list`, `config list`, `config get` not naming `oauth_token`, `auth status` with no `-t`) run the recorded gh with no token, on the placeholder folder and four empty token keys. Every other `auth`, `config`, `alias` and `extension` command is refused `gh/local`. `gh-app.mjs git` lets `core.editor` and `sequence.editor` through, and the guard's copy of its list does too. `status` reads the per-provider record.
- `pact/review.md`, `AGENTS.md` and the agent docs say a plain `gh` counts as `gh-app.mjs gh` where `status` prints `gh environment: installed`. `docs/threat-model.md`, `docs/agent-identity.md`, ADR 0192 and ADR 0175 say what holds now: the deny-list in place of sorting where the cell holds, extensions run through the shim with an app token, and the git config keys that pass there.
- Codex and Antigravity keep the parser until T4 and T5 record them. A command inside another shell's string (`cmd /c "gh pr merge 5"`, `bash -c "…"`) passes the parser in a cell that doesn't hold. The owner left that as it is.

**Record**

- Linear PACT-254: the spec (rev 3, attached) and its two review rounds.
- Linear PACT-259: the build, and the Test round comment with each lens report.
