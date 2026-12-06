# 2026-12-06: the identity rows cover what only the parser caught, and the guard can answer without it (`PACT-187`, T4a)

T3 put the identity rows beside the old identity parser. Before T4b cuts the parser for Claude Code on Windows, every shape that only the parser refused needs a row or a check, and the comparison needs a way to run the guard without the parser. T4a adds refusals and cuts none.

- **The rewrite beats an ask.** An Antigravity `overwrite_ask` used to lose to a table ask such as `cleaner-override`. Antigravity then showed the original command, which ran without the pinned gitconfig. Now the rewrite wins, and its reason names the table rule. `identityAnswer` is typed as never returning an allow, and each hook still fails `internal` on any other decision.
- **`env`'s options.** The rows read `env -S` and `--split-string` in every spelling as a clear. They read GNU long-option prefixes (`--uns`, `--ignore-e`), and short clusters from left to right, so the first of `u`, `a`, `C` or `S` takes the operand. These hits are added to the old reading, never put in its place.
- **`GIT_CONFIG_GLOBAL` on its raw text.** The `pinned-gitconfig` let-through needs every raw spelling in the call to be one the guard's advice prints for that shell. A PowerShell value is read up to the end of its statement, a pipeline after it included, and a `SetEnvironmentVariable` literal must be followed only by `,` or `)`. A written-out path is refused for a `~` only when the `~` leads, since a Windows 8.3 name holds one, and it must still equal the recorded path exactly. A `$HOME`, `~` or `$env:USERPROFILE` spelling passes only when the call doesn't override `HOME` or `USERPROFILE`, and when the hook's own variable is the pin's home.
- **Git's environment.** With the gh environment installed, a Claude Code call that holds `git` as a word is denied `identity-git-env` in three cases: the hook's `GIT_CONFIG_GLOBAL` is missing or isn't the pinned gitconfig, `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS` or `GIT_CONFIG_SYSTEM` is set, or the pinned gitconfig isn't a regular file. A session opened before the install's apply has to restart. An askpass session is left to the parser, which refuses its writes.
- **T3's lows.** `local` is read like `declare`, and a bare name under either is an unset. Only the segment's own program counts as an item command. `Environment::` and `-PSProvider Environment` are read as the Env drive. `$env:NAME,` is an `other` hit. The `gh auth` token row meets `-t` anywhere after `gh auth`, as in `gh auth -at status`.
- **A rows-only switch.** `answerCall` takes `parser` (default `true`). No hook passes it yet. The replay uses it, and T4b will set it.

**Rolling back:** revert the merge, then dry run and apply at the reverted head.

## Record

- Issue: `PACT-187`, T4 of `PACT-178`
- Spec rev 2.3, its two review rounds, the lead's decisions and the Test records: comments on `PACT-187`
