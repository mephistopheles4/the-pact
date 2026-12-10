# The identity env rows are gone

PACT-258, the first ticket of PACT-254. The guard's identity env rows refused a command that set, cleared or unset one of the gh environment's keys. In the guard audit (GRIM-401) they refused 53 calls, and every one was a mention: a grep pattern, a string, a test fixture, never a change. The owner wants them removed, not tuned: "I feel like they should be removed completely. It's pretty hard to tune something like that." The environment the install writes stays.

- `pact/guard/guard.mjs`: the `env` row kind and its readers are deleted, with the hook's two text matchers, a call naming the gh config folder or `hosts.yml`, and `env` with an option in a call holding `gh`. The hook's state checks stay: they read the hook's own environment and the gh config folder, never the call's text.
- The `gh auth` and `git --config-env` rows carry a `program` and meet only a command that runs `gh` (or `git`), past its wrappers. Text the shell runs is still a command: a `$( )` or backtick, in double quotes too, an `@" "@` here-string, and now a heredoc whose delimiter isn't quoted. Text it doesn't run, and a command inside another shell's string, isn't. Their Claude Code deny rules go, and an install drops them from an old setup (`RETIRED_DENY`).
- `gate/install-core.mjs`: the remaining identity rows carry no `harness`, so every harness's hook reads them while `agent-identity` is on, with or without the gh environment.
- `docs/threat-model.md`, `docs/agent-identity.md` and ADR 0192 say what holds now. `Who counts as you` gains R14: a command that changes its own environment reaches the owner's login. The spelling gaps that only the removed checks had (R4 to R9, R13) are gone.
- Covers PACT-195, PACT-203, PACT-204 and PACT-205, which were misfires and gaps in the env rows, and PACT-197, whose glob reading went with them.

**Record**

- Linear PACT-254: the spec (rev 3, attached) and its two review rounds.
- Linear PACT-258: the build, and the Test round comment with each lens report.
