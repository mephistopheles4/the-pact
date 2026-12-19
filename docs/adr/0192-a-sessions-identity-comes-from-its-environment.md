# A session's identity comes from its environment

Amended by [ADR 0215](0215-agent-identity-comes-from-gh-app-auth.md) (`PACT-287`, 2026-12-18): the placeholder login and the empty token keys stay, beside `GH_APP_AUTH_CONFIG`; the shim, the `PATH` snapshot and `PACT_GH_PROVIDER` are gone.

Framed by [ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md): the guard catches mistakes and ordinary command shapes, not a session set on getting past it.

Amended by `PACT-258` (2026-12-10, the PACT-254 spec's S3): the guard no longer checks for overrides. Every `identity-env-*` row is deleted, and so are the hook's two text matchers (a call naming the gh config folder, and `env` with an option), on the owner's word that they "should be removed completely"; in the guard audit they refused 53 calls, every one a mention. The rows that remain refuse only what changes who `gh` or `git` acts as or hands out a credential, load for every harness, match a command rather than text, and are no longer Claude Code deny rules. A command that changes its own environment reaches the owner's login (threat model, R14). The environment itself, and the hook's state checks, stand.

Amended by `PACT-259` (2026-12-10, the PACT-254 spec's S4): where the parser is retired, it is retired per harness by record. `rules.json`'s `ghEnv` names each harness whose cell holds the gh environment (today `{ "claude": true }`, Claude Code on Windows; an older `true` reads the same), and for that harness the hook runs no identity parser. The rows, now a deny-list that adds a `gh config` call naming `oauth_token`, and the hook's state checks answer alone, so a plain `gh` write and a chained `git` write run as the app. A harness is recorded only where its hook compares the session's live environment; a record alone never turns the parser off.

Superseded in part by [ADR 0197](0197-the-gh-environment-holds-on-every-cell.md) (`PACT-260`, 2026-12-10, the PACT-254 spec's S5 and S7): the gh environment is installed in Claude Code on every OS and in Codex where a codex app is pinned, the per-OS gate (`GH_ENV_MEASURED`) is gone, and `ghEnv` records a harness only where its hook sees the environment (Claude Code; Codex once measured).

## Decision

- **The environment carries the app's identity.** Where the gh environment is installed (Claude Code on Windows, measured), the install's `settings.json` `env` gives every shell the session starts a placeholder login (`GH_CONFIG_DIR` pointing at a folder whose `hosts.yml` holds `pact-no-login`), a `gh` shim first on `PATH` that runs `gh` as the app, the four token keys set empty, and `GIT_CONFIG_GLOBAL` pointing at the app's gitconfig. A plain `gh` or `git` call then acts as the app wherever an installation covers the repo (elsewhere `git` falls back to the owner, below); the guard doesn't read what it does.
- **The guard checks for overrides.** It no longer has to judge each call's target for the app to be used. Its identity rows (rules in `rules.json`) refuse a command that changes, clears or unsets a key the environment carries, or rewrites git's credential and URL settings, and the hook's gh and git checks refuse a call holding `gh` or `git` as a word when the hook's own environment, or the gh config folder, isn't what the install wrote. Each refusal names keys, never a value.
- **The identity parser is retired only per measured harness and OS.** It still runs in every harness, beside the rows in Claude Code. It is retired for a harness and OS only after a measurement shows the environment holds there, under the per-OS gate (`GH_ENV_MEASURED`). Elsewhere (Codex, Antigravity, macOS, Linux, Claude Code cloud) the parser alone holds.
- **`Who counts as you` narrows but stays open.** Against ordinary command shapes, a session's `gh` and `git` now carry the app. The class stays: the credential helper's owner fallback hands the owner's own credential to a git call on a repo no installation covers, the keyring stays readable, and a program the session writes can start `gh` without the placeholder. A steered session's reach to the owner's login is unchanged while the owner fallback stands.

## Why

The parser judged each command's text to decide whether it would reach the owner's login, and every new spelling was a new gap. With the identity in the environment, an ordinary call is the app's by default, and the guard only has to notice a call that changes that environment, which is a shorter list of shapes to read.

## What it costs

- Two setups to describe and keep true until every harness and OS is measured: the environment with the rows, and the parser.
- A session opened before the install's apply keeps its old environment, and the hook refuses its `gh` and `git` calls until it restarts.
- The routes the threat model lists under `Who counts as you` (the owner fallback, the keyring, a program that drops the key, a writable gh config folder, paths past the shim) stay open, and the proxy and certificate routes stay Hardening notes until fixed.
