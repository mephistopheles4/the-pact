# 2026-12-05: a session's `gh` acts as the agent app, and the identity rows join the guard (`PACT-186`)

With `agent-identity` on, a Claude Code session's plain `gh` still ran as the owner's own login: only `gh-app.mjs gh` and the poster ran as the app, and nothing made a session use them. The guard's identity parser was the only check on commands that unset or override the identity's environment.

- **The gh environment, for Claude Code on Windows.** With the switch on, Claude Code taken, on Windows and outside Claude Code cloud, the install writes a placeholder gh login (`~/.pact/gh-config/hosts.yml`), the `gh` and `gh.ps1` shims with their marker in `~/.pact/gh-shim/`, and seven more `env` keys: `GH_CONFIG_DIR`, the four token keys empty, `PACT_GH_PROVIDER` and `PATH` with the shim folder first. A plain `gh` then runs `gh-app.mjs gh --shim`; the real `gh`, reached any other way, sends the placeholder and gets a 401. Elsewhere the dry run says `gh environment: not installed (<harness> on <platform> is not measured)`, and the install is T2's.
- **The install's Node by full path.** The shims and Claude Code's `claude.cmd` name the install's Node, since the session's `PATH` is the one the install recorded. `PATH` comes from the install's own terminal; inside a session the recorded one is kept.
- **Order, refresh and restart.** Files before keys on, keys before files off. An apply that writes the gh environment runs `gh-app.mjs refresh --provider claude` itself, so the owner no longer runs it by hand after that apply. The runner, whose environment is allow-listed, only asks for it, with `REFRESH: claude` as its stdout line right before its pass; the bootstrap (`gate/install.mjs`) then runs it with the owner's own environment, less gh's token keys, `GH_HOST`, `GH_DEBUG`, `DEBUG`, `GH_CONFIG_DIR`, `PACT_GH_*` and `NODE_OPTIONS`, since gh finds the owner's login only there. A failed refresh exits 1 after the writes. Off keeps `gh-path.json`.
- **The identity rows.** `rules.json` gains Claude Code rows of two new kinds, `env` and `gitConfig`, plus `gh auth` rows, judged before the identity parser; the parser stays until T4. With the gh environment installed, the hook also denies a `gh` call when its own environment lost a key the install wrote.
- **gh-app.mjs and the owner calls.** The `://` check reads only the endpoint and what comes before it; a cached anchor gone private is found again once; the shim entry passes standard input on; a read outside any clone takes the public-read token. The poster runs the recorded `gh`, and its and the tracker author checker's owner reads drop `GH_CONFIG_DIR` and `PACT_GH_*`. `status` adds five lines.

**Rolling back:** turn `agent-identity` off and apply at this commit first, then revert the merge and apply. An older installer leaves the seven keys in `settings.json` and deletes the files they name.

## Record

- Issue: `PACT-186`, T3 of `PACT-178`
- Spec rev 2.1, its review rounds and the Test records: comments on `PACT-186`
