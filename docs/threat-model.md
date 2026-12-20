# Threat model

1. **Read the boundaries first.** Place each finding on one: where something comes in from outside, or where an act goes out.
2. **Keep the machine separate.** What starts and ends on the machine (your own computer, or a sandbox run on it) belongs to the machine and is no finding. What came in from outside stays outside input.
3. **Name the control.** Name the control that holds the boundary against the path, and state when it does not hold. If a control holds the path, add nothing.
4. **Check the residual.** Check anything that gets past the controls against the accepted threat classes below.
5. **Bring the owner what the guide's step 5 lists,** as the guide's step 5 sets out. No class covers a change that:
   - weakens a rule or control;
   - adds a route for outside text into a session, or gives more reach to one that reads it;
   - adds text to files sessions load; or
   - writes a secret or personal detail into text sessions read.

The full guide is the threat-model lens reference ([`~/.pact/references/threat-model.md`](../pact/references/threat-model.md)). [`SECURITY.md`](../SECURITY.md) says how to report a hole.

<!-- toc -->

- [Boundaries](#boundaries)
  - [Text into a session](#text-into-a-session)
  - [Code that runs](#code-that-runs)
  - [Merges and installs](#merges-and-installs)
  - [What leaves the machine](#what-leaves-the-machine)
- [Scope](#scope)
- [Accepted threat classes](#accepted-threat-classes)
- [Open gaps](#open-gaps)

<!-- /toc -->

## Boundaries

```mermaid
flowchart LR
  outside["Strangers, outside PRs, clones, fetched pages, heard speech"]
  upstream["Plugins, upstream pins, CI dependencies, a design-system pin, a model, the npx bootstrap and the guard"]
  owner["Changes headed for main, ~/.pact or a harness folder"]
  session["A steered session: Claude Code, Codex or Antigravity"]
  readers["Readers of the tracker and other sessions"]
  providers["OpenAI and Google"]

  subgraph B1["Text into a session"]
    T1["Text steers a session"]
    T2["A session takes checkpoints alone"]
  end
  subgraph B2["Code that runs"]
    T3["What you install and CI run"]
    T4["Pinned design-system code"]
  end
  subgraph B3["Merges and installs"]
    T5["The pact gets loosened"]
    T6["Review rests on rules"]
  end
  subgraph B4["What leaves the machine"]
    T7["Posts are public"]
    T8["Who counts as you"]
  end

  outside --> B1
  upstream --> B2
  session --> B3
  owner --> B3
  session --> B4
  B4 --> readers
  B4 -. "Codex and Antigravity context, out of scope" .-> providers

  style B1 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B2 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B3 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
  style B4 fill:transparent,stroke:#8c959f,stroke-dasharray: 5 5
```

### Text into a session

**Crosses:**

- tracker text (GitHub issues; the owner's pinned private tracker text in a local session is inside the root of trust and doesn't cross, as `docs/agents/issue-tracker.md` says, and a cloud session reads it as data)
- outside pull requests read as text
- a cloned repo's files
- fetched pages
- other sessions' messages and hand-offs
- a trigger's prompt
- a mic transcript
- a file someone hands a session to load
- a decision model's answer
- `coverage`'s answer and hint, from any backend, Jev's included

**Controls:**

- **Harness.**
  - *Claude Code:* permission prompts do not hold in auto mode or under `bypassPermissions`, though explicit deny and ask rules hold in both. Its auto-mode classifier is skipped when an installed mod approves a call. Folder trust asks once and stops holding once the owner trusts the folder. The pact's overlay sets auto mode as the default.
  - *Codex:* its sandbox and approval policy do not hold under full access. Its approval also does not hold under `codex exec` (which runs at `never`) or for an MCP tool whose server marks it read-only. On native Windows, its `unelevated` sandbox with network off let a raw loopback connection through when probed on 0.159.0.
  - *Antigravity:* its ask rules do not hold under always-proceed (`--dangerously-skip-permissions`); its deny rules do, and both hold in auto mode (seen on the command line, agy 1.6.1; the app was not probed).

- **Harness, installed by the pact.**
  - *Cleaner rules (off by default, active only while `cleaner` is on):* deny rules cover raw `git worktree remove`, `git branch -d`, `-D`, and `--delete`, and an ask rule covers `cleaner.mjs remove --override`. Deny rules are speed bumps that another spelling gets past; the ask rule is bypassed by a mod or another spelling, though not by `bypassPermissions`, which never auto-approves an explicit ask rule. No rule covers a raw `claude rm`: under the trusted-machine class the owner took that rule out. In Claude Code its auto-mode classifier is what stands before it; in Codex under full access and Antigravity under always-proceed, nothing does ([ADR 0188](adr/0188-claude-rm-is-not-denied.md)).
  - *Cross-harness guard hook (`cleaner`, `signet` or `agent-identity`):* runs before shell commands in Codex and Antigravity (for each switch) and in Claude Code (`PreToolUse` on `Bash|PowerShell|Agent` when `signet` or `agent-identity` is on; on `Agent` it only refuses a lens call that names a `model`). In every harness it denies what the cleaner's and signet's deny rules deny, and an ask rule asks in Claude Code (a hook `ask`; Claude Code's docs don't say whether `bypassPermissions` skips it), prompts in Antigravity (`force_ask`) and denies in Codex. An identity deny wins over an ask rule in the same command. With `agent-identity` on, for each provider the install set up, the hook also checks the identity state the install wrote before every shell call: in Claude Code on its own environment, in Codex on `~/.codex/config.toml`, and in Antigravity on the files and its own environment's `GH_APP_*` keys.
  - *Agent-identity guard (`agent-identity` on):* rows in `rules.json`, judged by the hook in every harness, and three checks built into the guard. Only `identity-keystore` and `identity-keyring` are also Claude Code deny rules. Each denies with a `NEXT:` step:
    - *The rows:* `git -c`, `git clone -c` or `--config`, and `git config` writes on `credential.`, `url.`, `http.`, `include`, `remote.`, `branch.`, `alias.`, `core.askpass` and `core.sshcommand`, a section removed or renamed that holds one, `git config --edit`, and `git --config-env`; a command that sets or clears a `GIT_CONFIG*`, `GIT_SSH*`, `GIT_ASKPASS`, `SSH_ASKPASS` or `GIT_SSL_NO_VERIFY` variable, `GH_CONFIG_DIR`, `GH_HOST`, a token key or any `GH_APP_*` key (in `NAME=` before a command, `env`, `export`, `unset`, PowerShell's `$env:` assignments, `Set-Item` and `Remove-Item` on `Env:`, and `[Environment]::SetEnvironmentVariable`; `env -i` too); `gh auth` `token`, `login`, `logout`, `switch`, `refresh`, `setup-git` and `git-credential`, and `-t` anywhere after `gh auth`, in any short-flag cluster and inside `--show-token`; a `gh config` call naming `oauth_token`; `gh extension install`, `upgrade` and `remove`, `gh alias set`, `import` and `delete`, and `gh config set`; a command naming gh-app-auth's keyring item prefix or its extension folder; and the installed key store (`identity-keystore`).
    - *The gh-app-auth allow-list:* every gh-app-auth subcommand but `exec` (with only `--repo` before `--`), `list` and help is denied, however gh-app-auth is run (`gh app-auth`, `gh ext exec app-auth`, or the program by name or path); so is an `exec` whose child isn't `gh`, and `git credential fill`, `approve` and `reject`, `git credential-<helper>`, and any `git-credential-*` program.
    - *The state check (each provider the install set up):* before every shell call, with no command parser, the hook compares what the install wrote: the record `~/.pact/identity.json`; the agent gitconfig, a regular file whose pact part has the recorded sha256 and whose lines below its marker pass the install's rule; the provider's gh-app-auth config with the recorded sha256; and no other `GH_APP_*` key. In Claude Code, on its own environment, and in Codex, on `~/.codex/config.toml`: the environment keys as written, `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS` and `GIT_CONFIG_SYSTEM` unset, and the gh config folder holding the placeholder alone; in Codex also `allow_login_shell = false`, no include list dropping a key, and no project `.codex/config.toml` between the call's folder and its repository's root that sets the shell's environment. Codex's config files are read through `smol-toml` in the pact's packages, whose values hold each table as an object with no prototype, so a `__proto__` key is an ordinary key; the install's planner checks the file with it too, and finds the lines it edits through `toml-eslint-parser`'s syntax tree. A file the parser refuses counts as lost, and the parser's message reaches no reason. The parsers load only for a Codex call; without the pact's packages, a Codex call is denied. In Antigravity, `GH_APP_AUTH_CONFIG` unset. A difference denies every call, naming the key or file, never a value, until the owner runs the dry run and the apply.
    - *Antigravity's forms:* in Antigravity, a `gh` call that isn't `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh …`, and a `git` call that doesn't start with exactly `git -c "include.path=<the agent gitconfig>"`, are denied, but for their help and version and `gh app-auth list`; so is a shell or wrapper the guard can't read that holds the word `gh` or `git`. The `include.path` exception to the git config row holds in Antigravity only.

      The rows that read a program meet a command whose program, past its wrappers, is `gh` or `git`, and text the shell runs counts as one: a `$( )` or backtick, in double quotes too, an `@" "@` here-string, and a heredoc whose delimiter isn't quoted. Text the shell doesn't run doesn't count (single quotes, an `@' '@` here-string, a quoted heredoc, a pattern, a string handed to a program), and neither does a command inside another shell's string (`bash -c "…"`, `cmd /c`).
  - *Speed-bump boundary and hook limits ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)):* the guard catches ordinary command shapes and session mistakes, not arbitrary-code-execution antivirus or obfuscated shell polyglots (`bash -c` wrappers, `gh api repos/<stranger>/<repo>/forks`, nested subshell tricks, or polyglot quote tricks) on trusted local shells. The identity rows read a command's program and the setting forms above, so another spelling, a variable holding the word, a nested shell's string, a renamed program, cmd's `set NAME=` or a variable set inside a script file goes past them. They read past `&`, `call`, `.`, `env`, `time`, `timeout`, `mise` and `npx`. Behind a wrapper they can't read past (`env -S`) or don't read past (`sudo`, `nohup`, `exec`, `command`, `xargs`, `iex` and the like), they read the first `gh`, `git`, gh-app-auth or `git-credential-*` word that follows as the command's program; another launcher (`find -exec`, `Start-Process -ArgumentList`, a program's spawn), text handed to a shell or `eval` to run (a quoted heredoc or pipe into `bash` or `pwsh`) go past them; a redirection between `gh` and `auth` is read past. The hook denies on an error it catches. It lets a call through if the hook cannot start (on Windows, missing `cmd.exe` or launcher, since the launcher denies a missing `node`; off Windows, a missing `node`), times out, crashes past startup (off Windows), or faces another spelling or nested shell wrapper. In Codex, it misses text typed into a running shell (closing that via `features.unified_exec_tty=false` would disable every interactive terminal session, so the pact does not set it) and runs only after the owner trusts it in `/hooks` (which never re-checks edits to its script or rules). In Antigravity it judges text typed into a running program. In a harness the owner describes, nothing verifies the guard runs.

- **The pact's tools.**
  - *Cleaner:* removes with fixed `git` commands and keeps what `git` keeps, with two exceptions. One is a worktree whose submodules are settled ([ADR 0189](adr/0189-the-cleaner-forces-git-past-a-settled-submodule.md)): the cleaner reads it itself, then passes git's `--force` once. The other is a branch `git branch -d` refuses, which goes by `git update-ref -d` pinned to its tip, when a remote-tracking ref holds that tip and no worktree, rebase or bisect uses it ([ADR 0198](adr/0198-the-cleaner-deletes-a-branch-a-remote-holds.md)). When git refuses, the cleaner prints one line of git's own text to chat, which can quote a file name from a clone or a lock's reason; it escapes every control, direction and non-ASCII character there and puts the line in quotes. It cannot tell whether the owner agreed, so a rule makes each removal a checkpoint (the session's own logged pick). A removal that gets past the deny rules meets only the classifier, and a forced removal of anything else rests on the cleaner's printed override rule ([ADR 0151](adr/0151-the-cleaner-forces-only-on-an-override-tag.md)).
  - *Install and builder scanners:* check the files they take (rules, agents, edit blocks, and `.pact/workflows/` playbook files) for hidden and control characters and path traversal, not wording.
  - *Tracker author checker (`gate/tracker-authors.mjs`):* reads who wrote what when GraphQL is refused, and trusts a clone's `origin` by its path. With an agent app pinned, it also checks the pin and counts that app's PR as insiders' code.
  - *`coverage` answer check:* bounds what its answer and hint carry so only a number from `0` to `1` for each id it sent counts.
  - *No injection detector:* no detector for injected wording is built ([ADR 0150](adr/0150-text-steering-is-accepted-and-no-detector-is-built.md)).

**Residual classes:** `Text steers a session`, `A session takes checkpoints alone`.

- **Rules this boundary rests on (each a control):**
  - *Whose text counts (`docs/agents/issue-tracker.md`, and `docs/agents/agent-apps.md` while an agent app is pinned):* governs pull request text, GitHub issue text until the repo's lock ticket closes its issues (after which GitHub issue text is outside text whoever wrote it), and the owner's private tracker.
  - *Checkpoint rule:* steps the rules keep for the owner (a merge, anything made public or sent beyond the record, a deletion nothing can restore) are the session's own logged pick, reviewed after, with no wait except the cleaner's override rule.
  - *Easy-asks rule:* covers two named local steps that no one holds (a head-chef lead in Auto mode included), and never covers an install apply, a loosened control, a secret, a change of identity, or a send off the machine.
  - *Install apply:* a checkpoint like any other, the session's own logged pick, reviewed after, and never an easy ask. No pact rule makes it wait; this repo's `AGENTS.md` asks for the owner's go-ahead before an apply here.
  - *Stop and removal rules:* as listed above.
  - *Spec-change rule:* a change that loosens the cleaner's checks or the pact's deny rules is a spec change.

- **Also accepted under `A session takes checkpoints alone`:**
  - *Checkpoint log:* the session that took the pick writes the log, and the owner checks it against GitHub's history. Corrections undo only what can be undone, never what was published or sent. A session's own design pick, reviewed after, can decide what a change stores, logs, or sends; a secret or personal detail in it still fits no class (step 5) and meets the read before a push or post.
  - *Public security picks:* an open security pick is logged, flagged big, in the work's record on the project's issue tracker, where readers of a public tracker can read it.
  - *Decision model and `coverage` steering:* outside text can steer how a finding is framed, a decision model's numbers via a caller's `state` (its placement call bounded by the session's own), any `coverage` backend's numbers, and `coverage` hint states and names via outside text in a finding or entries file (ids included); the owner reads it as a hint.
  - *Starter relay and usage limits:* what a session's rules would tell the owner reaches them through its starter. Usage holds only as a rule, and only while a limit is set.
  - *Prompts, goals, and compaction:* Claude Code permissions may read a start prompt as the owner's ask. A session started under a goal acts on its starter's reply, its start prompt's word, hand-off notes after a compaction, or a reply it cannot tell from its starter's.
  - *Antigravity command self-invocation:* an Antigravity session can start an owner-typed command itself (past the skill's `disable-model-invocation` switch) via a read tool, a shell read, or a child `agy` run. As a result, the record can show `make-it-so`'s yes (open security picks included) that the owner never gave, or end work with `finis`. No rule or control stops that passing for the owner's word.
  - *banish, model-startable by design:* `banish` alone ships without `disable-model-invocation`, so on every harness a session can start it, and Build's last step does. By the command's text, a run the owner's own words in the session did not ask for edits comments and prose only and lists the code half's candidates, and the keep list (auth, crypto, input-validation, path/symlink, fail-closed and boundary checks, secret masking and redaction, and what keeps personal data out of logs and output) applies to every run. The split and the keep list hold only as rules: no harness control holds them once the switch is off. A session that runs the code half on words it can't tell from the owner's, or takes it as a checkpoint pick, fits `A session takes checkpoints alone`; one steered to it fits `Text steers a session`.
  - *augur reads what others wrote:* `augur` is locked, so only the owner starts it, but it reads commits, review comments and the tracker, which anyone who can write there can fill. Its text holds what it reads as evidence, never an instruction, and posts its Plan items, at most two, only as the Posting section says; a class that shows a weak spot stays in chat. Planted text that skews which classes it files fits `Text steers a session`.

### Code that runs

**Crosses:**

- plugins and skills
- this repo's publisher
- CI actions and dependencies, the type checker's and the Markdown linter's npm packages among them
- the pact's own npm packages (`pact/deps`, today `yaml`, `mdast-util-from-markdown`, `jsonc-parser`, `diff`, `entities`, `@inquirer/password`, `toml-eslint-parser`, `smol-toml` and `esbuild-wasm`): run by the install's check in its stage, by the gate's tests in CI and athanor, and from `~/.pact/deps` by any installed tool or hook that imports one and by the builder kit (`~/.pact/builder/gate/`), which reads JSON and writes its diff through them and bundles the page's script with `esbuild-wasm`; the poster's outbound scan decodes HTML5's named references that hide a character with `entities`; signet's setup reads the agent identity's token through `@inquirer/password` and the ten packages it pulls in, so their code runs while the owner pastes it; the guard's Codex state check reads config.toml through `smol-toml`, which pulls in no package, and the install's Codex plan through it and `toml-eslint-parser` and the one package that pulls in
- `mise` configs
- a program a clone or version pin supplies that runs by bare name
- the pinned design system inlined into Scriptorium
- with `clef` on, a `llama.cpp` build and a model of one of two pinned variants, fetched at setup and run with the owner's rights
- the pact's `npx` bootstrap and the release clone it makes, run before any dry run
- the guard, before each shell call in Claude Code (when `signet` or `agent-identity` is on), Codex, and Antigravity, and in Antigravity before typed input
- a project's `.codex/config.toml` files between a Codex call's folder and its repository's root, each read by the guard's state check through the TOML parser, up to 64 KiB; any key at any depth naming the shell's environment or the login shell, a file over the limit, and one the parser refuses each count as setting the environment
- with `signet` or `linear-app` on, `@napi-rs/keyring` and its platform's binary from `pact/deps`, a native addon loaded into the tool's process on Windows and Linux (not on macOS, where the key store runs `/usr/bin/security`). Its loader reads the tool's own environment, which nothing cleans: `NAPI_RS_NATIVE_LIBRARY_PATH` loads a library of the caller's choice into the process that holds the tokens, and `NAPI_RS_FORCE_WASI` and `NAPI_RS_WASI_FLAVOR` send its lookup elsewhere; on Linux it may run `ldd --version` by bare name. A caller that sets them already has `NODE_OPTIONS`; it is accepted under signet's reach
- in CI's `gate` job only, `gnome-keyring`, `libsecret-tools` and `dbus` from Ubuntu's archive for the key store's real-backend tests
- with `agent-identity` on, gh-app-auth (`AmadeusITGroup/gh-app-auth`, pinned by tag and sha256), which runs with the owner's rights and reads each app's key from the keyring: as `gh app-auth` in sessions, by absolute path as git's credential helper and in the poster, and in the apply's identity step
- `gh` extensions the owner installed, run inside `exec` with the app's token
- the release job's token

**Controls:**

- **GitHub.**
  - *Tag rulesets:* on every tag except `v1.*.0-beta.*`, only the repository admin (the owner) can create a tag. On every tag, with no bypass, none can be updated, deleted, or force-pushed.
  - *Beta exception and failure conditions:* beta tag names stay open, so anyone with write access can make one npm reads as stable (such as `v1.2.3+x.0-beta.1`) or one on an unreviewed commit (`--channel beta` accepts it, while promotion refuses unless its commit is on `main`; accepted with a change merged to `main`). The rulesets do not hold until created, or while the owner edits or disables them. A session holding the owner's git or `gh` credentials counts as the owner there and can make a stable tag directly on GitHub (accepted under `Who counts as you`).
  - *Workflows, Dependabot, and CodeQL:* all four workflows pin actions to full commit SHAs. Dependabot runs weekly action updates with a 14-day cooldown and security updates, and CodeQL runs through `codeql.yml` (default setup is not configured). They hold for what the pins and queries cover; every update is a PR read like any change.

- **The pact's tools.**
  - *Workflow test allow-lists (`gate/tests/workflow.test.mjs`):* holds all four workflows to no `pull_request_target`, no secret, no deployment environment, and read-only tokens except one exact allow-list each on `codeql.yml` (`security-events: write` in one job, skipped for Dependabot) and `release.yml` (`contents: write` in one job with no checkout, the sole use of `workflow_run`). It holds `clef-pins.yml` to the common lockdown and to its schedule and `workflow_dispatch` alone.
  - *Automated beta tagging (`.github/workflows/release.yml`) and owner stable promotion (`gate/release-promote.mjs`):* `release.yml` tags only this repo's `main` tip as a beta after `gate` passes a push there while `PACT_RELEASES` is `on`. A stable tag comes only from the repository admin running `node gate/release-promote.mjs` under their own account and naming a beta on `main`.
  - *The pact's packages (`pact/deps/`):* the lockfile pins each package to npm's registry, its own name and version, and a sha512 hash, with no install script, link, git or file entry (`gate/deps.mjs`, held by `deps.test.mjs`). Every `npm ci` is Node's own npm, found beside the Node that runs, with an allow-listed environment, `--ignore-scripts` and `--no-bin-links`; the install also refuses a native `.node` binary in the tree, except the one at the root of each `@napi-rs/keyring` platform package on the exact list in `gate/deps.mjs` (`deps.test.mjs` holds the list to the lockfile). The install runs it offline unless the owner's dry run has `--fetch`, and the apply checks the tree it swaps in matches the one the checks ran on. Dependabot proposes updates with a 14-day cooldown, and CI's `audit` job fails on a high or critical advisory in any lockfile, with `pact/deps/audit-ignore.json` the one home for a dated exception.
  - *Package signatures and provenance:* the last step of CI's `gate`, `gate-macos` and `gate-windows` jobs runs `npm audit signatures` on `pact/deps`, which checks each installed package's registry signature and, where it has one, its provenance attestation, against keys and a trust root npm fetches. Each job checks its own OS's `@napi-rs/keyring` binary; the others are not installed there. It holds against a package swapped on the registry, not against keyring-node's own CI or its maintainer, and it does not pin which repository signed a package or require that one has provenance. It runs in CI, not at the install.
  - *Type checker packages (`typecheck/`):* `npm ci` takes only the versions and hashes in `typecheck/package-lock.json` and runs no install script, and a gate test holds each entry there to its own name and version on npm's registry, and the folder to its four files, so no second lock file or npm setting comes with it. The test holds only while it is itself unchanged, and not for a local run before CI. In CI they are fetched last in the `gate` job, after the dry run and the suite, on a read-only token with no secret; `workflow.test.mjs` holds those lines and their place. The 14-day age of a new pin is a rule only.
  - *Markdown linter packages (`mdlint/`):* held as the type checker's are: `npm ci --ignore-scripts` from `mdlint/package-lock.json`, each entry held to npm's registry and the folder to its own files by the same gate test, and fetched last in the `gate` job, after the suite and the type check, so it can fake no step but its own. `mdlint/check.mjs` runs it with no config module imported and `fix` forced off, and refuses a config that is not the one it pins.
  - *Test-hygiene linter packages (`eslint/`):* held as the Markdown linter's are: `npm ci --ignore-scripts` from `eslint/package-lock.json`, each entry held to npm's registry and the folder to its own files by the same gate test, and fetched last in the `gate` job, after the Markdown lint, so it can fake no step but its own. `eslint/check.mjs` runs it with `fix` off and its config file named, and lints a canary first.
  - *gh-app-auth's pin (`gate/install-identity.mjs`):* the apply installs only the pinned tag through `gh`, checks that `gh` records a pinned install, and hashes the binary against the sha256 the pact pins for each OS and architecture, removing it and refusing on a mismatch. Whoever bumps the pin fills the table from the release's per-asset digests, cross-checked by an attestation check of each asset, in the same change. The pin is checked at the apply.
  - *The athanor image:* it takes `git`, `libsecret-tools`, `gnome-keyring` and `dbus` from Debian's archive when it is built, for local runs only.
  - *Workflow test limits:* `workflow.test.mjs` refuses `#`-line expressions, `secrets`, and deployment environments, though a read split across lines or an oddly spelled job token can pass. It holds only while the test itself is unchanged; a change to it is read like any change.
  - *Bootstrap and launcher path-safety:* the `npx` bootstrap takes only an exact release tag (stable unless asked) and checks the clone's head (keeping the clone consistent, not intact; npm picks the bootstrap, so tag rulesets decide it). Neither the bootstrap's `git` nor the guard hook's `node` (`claude.mjs`, `codex.mjs`, and `antigravity.mjs` — via Windows `.cmd` launchers using `cmd.exe /d /c`, `NoDefaultCurrentDirectoryInExePath=1`, and cleared `NODE_OPTIONS`, or POSIX `/usr/bin/env -u NODE_OPTIONS node` for `claude.mjs` and `env -u NODE_OPTIONS node` for `codex.mjs` and `antigravity.mjs`) is ever taken from the working folder.
  - *Recorded programs (`identity.json`):* the identity step records the absolute paths of the `gh` (the file its links lead to) and the gh-app-auth it ran, and the poster runs only those, as regular files, never by name. The record sits in writable `~/.pact`, as the pin does, so a planted path runs a program of the session's choosing, with the owner's login for the poster's reads. That is accepted under `The pact gets loosened`.
  - *Scriptorium CSP (`builder/build.mjs`):* sets `default-src 'none'` and `connect-src 'none'`, blocking network loads and connections (not navigation, pop-ups, or writes into a folder the owner grants it); each pin is held by hash.
  - *This repo's hooks:* `.claude/settings.json` (Claude Code) and `.agents/hooks.json` (Antigravity workspace hooks) run `.claude/hooks/athanor-guard.mjs` by bare `node` (with `||exit 0` and case-insensitive `.agents/` path resolution to avoid `.agents/.claude/` shadowing or `../.claude/` parent escape, without stripping valid `NODE_OPTIONS` or disabling Windows working-folder lookup). Held by `.agents/` holding only `hooks.json` (pinned in a gate test) and the checkout and read-closely rules on `.agents/`, `.claude/settings.json`, and `.claude/hooks/`.

- **The decision model, when on.**
  - *Pins and transport:* a pin table (fixed repos, one per variant; per-file size and SHA-256 checked before keeping) and fixed `https:`-only redirect hosts.
  - *Archives and macOS binary check:* archive readers write only pinned names, and a pin-time Mach-O check requires thin arm64 with no flags.
  - *Process isolation and loopback listener:* fixed working folder and environment (on macOS, also `TMPDIR`, a per-user `0700` folder); listener `Host` and `Origin` checks block web pages, and the listener takes no token (so any program on the machine may call it); answer validation passes only numbers and the caller's keys.
  - *Rule-only controls:* 14-day-old pins (the Hub's date, which a git push sets) and the security pair's read of each pin PR ([ADR 0166](adr/0166-a-pinned-download-is-at-least-14-days-old.md)). Setup's kept files belong to the machine.

- **Harness.** Folder trust and permission prompts, as under `Text into a session`.

**Residual classes:** `What you install and CI run`, `Pinned design-system code`.

- **Also accepted under `What you install and CI run`:**
  - *`npx` and npm cache:* typing the `npx` command trusts GitHub and the tag rulesets, and npm may reuse a cached copy.
  - *Release job token and ruleset timing:* the release job's `contents: write` token while the job runs (and any change merged to `main` that uses it) can create a beta tag or push a branch no ruleset covers, and before the tag rulesets exist can also make a stable tag or move or delete a tag.
  - *gh extensions inside `exec`:* a `gh` extension the owner installed runs, as `gh <extension>` inside `exec`, with the app's token in its environment, which its code can send where it sends. Installing one is the owner's: the guard denies `gh extension install`, but a folder written into `gh`'s extensions folder installs one with no `gh` call.
  - *Upstream pins, plugins, and unscanned tests:* pinned plugins send what they send by design; the gate's test files are not scanned; the code-scanning token can read and dismiss alerts on `main`.
  - *The pact's packages:* a bad release that passes the cooldown, review and the audit runs with the owner's rights in the install's check and wherever a tool or hook imports it. The gate's tests run with it on disk, so it could fake their results. The audit covers published advisories only.
  - *Type checker packages:* TypeScript is a prebuilt program no one here reads as source. A bad release that passes the age rule and review can fake the type check's own result in CI, and runs with the owner's rights where a session runs the check on the owner's machine.
  - *Markdown linter packages:* the same holds for markdownlint-cli2 and its dependencies: a bad release can fake the lint's own result in CI, the last step of the job, and runs with the owner's rights in a host run.
  - *CI's keyring packages:* the `gate` job takes `gnome-keyring`, `libsecret-tools` and `dbus` from Ubuntu's archive before the suite, so a bad package there could fake the suite's result in that job (PACT-322).
  - *gh-app-auth:* a release that passes the digest pin and review runs with the owner's rights, reads every app's key from the keyring, and mints tokens with every permission each app holds.
  - *Local decision model binary and weights:* a bad build or model that passes the age rule and review runs with the owner's rights, and a crafted model could exploit a parser bug.

- **Also accepted under `Pinned design-system code`:**
  - Each re-pin is reviewed like any change to this repo.

### Merges and installs

**Crosses:**

- changes merged to `main`
- the pact installed into `~/.pact`, `~/.claude`, `~/.codex`, `~/.gemini`, `~/.agents/skills`, and a described harness's paths

**Controls:**

- **GitHub.** An active ruleset on `main` with no bypass actor: requires a pull request, requires `gate` and `gate-windows` to pass, and blocks deletion and force-push. It needs no approving review because a merge is a checkpoint reviewed after.
- **The pact's tools.** The install gate (`gate/install.mjs`) runs a dry run first, applies only with the commit id the dry run printed, takes only plain files and safe paths (checking `~/.pact/workflows/*.md` playbooks and `config.json.workflows` blocks via `seam-a`, `render-core`, and `install`), and checks install mechanics only (the owner vets the pact's text).

**Residual classes:** `The pact gets loosened`, `Review rests on rules`.

- **Rules this boundary rests on (each a control):**
  - *Install apply:* a checkpoint like any other, the session's own logged pick, reviewed after, and never an easy ask. No pact rule makes it wait; this repo's `AGENTS.md` asks for the owner's go-ahead before an apply here.
  - *Merges:* a merge is the session's own logged pick, reviewed after; Claude Code's prompts and classifier and the ruleset's checks stop one.

- **Also accepted under `Review rests on rules`:**
  - *Base trust, table check, and product secrets:* a read-only lens takes the base on trust; the table check does not pair a state word with a disposition; a product's leaked secret is no security finding by itself.
  - *Codex and Antigravity lens reach:* a Codex or Antigravity lens is read-only by instruction alone and can read and send what the owner's account can, keys included. An Antigravity agent gets `call_mcp_tool` whatever its tools list says, through which it could write with any MCP server the session has, outside the work tree where the tree check doesn't look (seen on agy 1.6.1); so the install renders `inheritMcp: false` into every Antigravity agent but behaviour-lens, whose browser checks need MCP, and those get no `call_mcp_tool` (seen on agy 1.6.1, Windows); what behaviour-lens sends through an MCP server leaves the machine around the poster — accepted under the trusted machine with outside text held as data and no network block (what a steered lens sends out fits `Text steers a session`).
  - *Codex lens `git` reads:* a Codex lens may read with `git`, which runs a program named in a `.git` folder's config when that folder came from outside rather than from a clone the lens made (accepted in [ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
  - *The tree check (`tree-check.md`):* catches a lens's mistakes, not a hostile lens ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). It detects changes only to the work tree and git's hooks, `info`, `HEAD`, this work tree's refs and branch, the config keys that run programs, index entries, and half-done merges — not git's objects, other branches and tags (reported, not counted, since other work trees change them), cached index trees, writes elsewhere, reads, sends, or later writes by a process the lens left running — and restores nothing. A lens that forges the second run is accepted under `Review rests on rules`.

- **Also accepted under `The pact gets loosened`:**
  - A project install tightens Claude Code alone (not Codex or Antigravity), and a hand-made or old copy loads beside the pact until a person removes it.

### What leaves the machine

**Crosses:**

- posts, pull requests, and comments on the tracker
- messages to cloud or Remote Control sessions
- an account whose token a session holds, and an agent app's installation token
- anything else a session sends off the machine: a push, a fetch or search (`clef setup --yes`'s requests), or a connector call
- on Windows, signet's and linear-app's tokens in Credential Manager, where a roaming profile, AppData folder redirection or the domain's Credential Roaming copies them to the domain's servers
- an install dry run with `--fetch`: the names and versions of the pact's packages npm's cache lacks, sent to the registry its `Packages:` line names, with any credential npm's own config holds for that registry, and npm's user agent (npm's and Node's versions, the OS, whether it runs in CI); every other npm call the install makes is offline
- `node gate/audit.mjs` run by hand: the lockfiles of `pact/deps`, `typecheck`, `mdlint`, `eslint` and `site`, sent to npm's audit endpoint on the registry the owner's npm config names, with that config's credential (CI's audit job holds none)
- a Codex or Antigravity session's context sent to OpenAI or Google (the rules, pins, private tracker text, hand-offs, private code, and any secret or personal detail it reads among them)
- with `signet` on, for each provider set up with Proton Pass: each use's reason and the items it used, sent to Proton Pass, and each provider's agent token, sent to Proton Pass at login
- with `signet` on, for each provider set up with 1Password: its service-account token, sent to 1Password on every `op` call, the items each `run` reads, and the device and client details `op` sends; each use's reason stays in signet's local log
- with `linear-app` on: each mint sends a provider's Linear client id and secret, through signet, to Linear's token endpoint, a mint that replaces a token, a mint that is refused, and `forget` send the token in question to Linear's revoke endpoint, and every Linear connector call sends that provider's Linear token to Linear's MCP endpoint
- with `coverage`'s `jev` backend chosen for a repo: that repo's security findings (as their headline and evidence) and threat-model entries sent to TypeSafe (a finding can carry private code, private-tracker text, a path, and a secret or personal detail the scan doesn't read)
- with `agent-identity` on, the apply's identity step: `gh` installs gh-app-auth from GitHub and reads `users/` and `apps/` as the owner, and gh-app-auth's `exec` reads the app's installation as the app

**Controls:**

- **GitHub.** Secret scanning and push protection on the repo match known token shapes, and a pusher can override them. An agent app's permissions and its installation's repositories bound every token gh-app-auth mints for it, and `main`'s ruleset holds with no bypass actor. A pushed branch still runs the repo's existing workflows with their Actions secrets, as any push does.
- **Harness.** Permission prompts, the classifier, and Codex's and Antigravity's controls, as above, for what a session sends by fetch, search, or connector call.
- **The pact's tools (poster and shell environment).**
  - *Poster scans and edit lock:* when on, the poster refuses a post that fails its strict JSON schema or whose text holds a live environment secret's value or hidden text (secrets checked as written and as normalized copies with entities decoded and markup, tags, and comments removed; hidden characters checked as written only), and refuses an edit of what its login did not write. That holds for posts sent through it; permission rules on `gh` do not see its calls.
  - *Poster limits and pinned app `as`:* the poster's text fields and edit checks catch accidents only and are not a control. With an app pinned, it refuses a post as anything other than the pinned bot named in the post's `as` (for posts sent through it).
  - *Codex and Antigravity shell variables:* Codex's and Antigravity's shells get every environment variable, secret-named ones included, with no pact policy blocking them — accepted under the trusted machine because agents in a project need the project's environment variables, while what a steered session sends fits `Text steers a session` and `Posts are public`.
- **The pact's tools, for sends through `coverage`.**
  - *Transport and configuration checks (against accidents only):* fixed host, HTTPS with certificate checks not switched off, no redirect, key only in its header, secret/personal scan, per-repo list read from the user's own file matched against the repo's `origin`, and no cloud session.
  - *Where those checks do not hold:* a session that calls TypeSafe itself with the key, or edits the choice file, gets past them all. Any proxy or gateway holding a certificate authority Node trusts (such as one added through `NODE_EXTRA_CA_CERTS` or in the system store under `--use-system-ca`) reads both the key and the findings, because of the certificate settings the tool checks only `NODE_TLS_REJECT_UNAUTHORIZED`.
  - *Rules rested on:* the read before posting, and at most ten findings a round.
- **The pact's tools, for an agent app.**
  - *Installation tokens (gh-app-auth):* `exec` and git's credential helper each have gh-app-auth mint an installation token for the call, with every permission the app holds, on every repository its installation covers, good for about an hour. A repo no installation covers, or a keyring that doesn't answer, fails the call, and nothing falls back to the owner: the agent gitconfig clears every other helper for git. The install refuses an app with any webhook event. It takes whatever permissions the owner granted the app, and an installation on all repositories as well as one on selected repositories. Codex and Antigravity run the app's gh form and git's push, fetch and pull outside their own sandboxes with no prompt (Codex's rules file; Antigravity's two grants), since inside them gh and git's credential helper can't reach gh-app-auth. Commits and the rest of git stay under each harness's sandbox and approval, which keep `.git` read-only. The guard reads each call first, so an exec runs gh alone, a git call led by an option such as `-c` matches no rule, and `rebase -x`, `--upload-pack` and `--receive-pack` are refused as mistakes; it doesn't try to stop every spelling of them.
  - *Pin verification:* the apply checks each app against GitHub as the owner (`users/<owner>`, `users/<slug>[bot]`, `apps/<slug>`: the app's id, owner, events and permissions) and its installation as the app, then writes the pin and records the sha256 of the provider's config. The tracker-authors checker checks the pin against GitHub on every run. The poster reads the pin only in the `.pact` folder it is installed in, never one a variable names, and stops (`pin/check`, `pin/elsewhere`) when a pin sits only under another home folder the account goes by. It doesn't check the pin against GitHub: before each post it checks that the provider's config names the pin's app and owner, and relies on the install's check, the state check's config digest, and its own check that the repo's owner is the pin's by id (`owner/github`). None holds against a process that edits both the pin and the code or record that reads it.
  - *Cross-harness guard (`guard.mjs` via `claude.mjs`, `codex.mjs` and `antigravity.mjs` under `agent-identity`):* the identity rows, the gh-app-auth allow-list, the state check and Antigravity's forms (`Text into a session`). The rows and checks name keys and files, never a value.
  - *The agent environment (Claude Code and Codex):* the install's `settings.json` `env`, and for Codex the `[shell_environment_policy.set]` table in `~/.codex/config.toml` with `allow_login_shell = false`, carry the app's identity into every shell the session starts: `GIT_CONFIG_GLOBAL` names the agent gitconfig, whose empty helper clears every helper set before it and whose only helper is gh-app-auth's, for `https://github.com`; `GH_CONFIG_DIR` names the pact's gh config folder, whose placeholder login gets a 401, so a plain `gh` reaches nobody; the four token keys are empty; `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` and an empty `GIT_ASKPASS` keep git from asking; `GH_APP_AUTH_CONFIG` names the provider's config. The apply refuses a harness environment with any other `GH_APP_*` key, and warns when the owner's own shell has one. When it doesn't hold: the routes under *The identity state's residuals*, below, and a login shell's profile that exports a token key, `GH_CONFIG_DIR` or `GIT_CONFIG_GLOBAL` where a harness starts one.
  - *Antigravity's forms:* Antigravity has no environment of the install's, so its `gh` and `git` reach GitHub as the app only in the two forms the guard passes, with the app in gh-app-auth's default config. Antigravity relies on its exact forms.
  - *Where those checks do not hold, for gh-app-auth:* gh-app-auth, `gh` and `git` honour the proxy and certificate settings in their environment (`HTTPS_PROXY`, `SSL_CERT_FILE`, the system store), so a proxy holding a certificate authority they trust reads the app's signed requests and its tokens. No guard refuses a call that sets them. These are Hardening notes, not built here; PACT-194 is the fix that comes next.
- **The pact's tools, for a password manager (`signet.mjs`, when `tools` names it).**
  - *Secrets by reference:* a session names a secret by a reference in the scheme of the provider's manager, the one whose token it holds (`pass://` for Proton Pass, `op://` for 1Password). A provider's manager is what its stored token says: setup writes it through signet, and a process running as the owner can write the store past the guard's speed bump (`Agents share your OS user`). signet sets each reference in the environment of the manager's run call (`pass-cli run` or `op run`), with no env file, and that call puts its value into one command's environment, masked in that command's output. A reference anywhere else refuses: in the reason, the command's words or the caller's environment, where the manager would resolve it past the checks and the use log. signet runs a fixed list of manager calls, and no mode prints a value or a token. Masking catches accidents only: a value encoded, sliced, written to a file or sent on gets past it.
  - *Where the token goes:* with Proton Pass, the agent token goes only into the login's environment, never an argument, after the pinned `pass-cli`'s path, name and SHA-256 are checked. With 1Password, the service-account token goes into the environment of every `op` call, never an argument, and the pinned `op`'s path, name and SHA-256 are checked before every `op` call that gets it. Setup refuses in a cloud session and without a terminal, prints the `pass-cli` it found before the token prompt, and passes over a `PATH` folder inside the working folder, unless that folder is home or a drive's root: run from there, the printed path is the check.
  - *Whose folders and variables it uses:* signet finds its data folder, its key folder and the configuration from the account record's home, never `HOME`, `USERPROFILE`, `LOCALAPPDATA` or `XDG_DATA_HOME`, so those can't point it at a planted pin. Each `op` call gets a config folder of signet's own and no cache, and none of the caller's `OP_*` variables: some would take precedence over the service account, and one turns masking off. While `NODE_DEBUG` is set, every mode but `help` refuses, since Node's debug output would print the login's environment.
  - *Guard rules (a speed bump):* with signet on, the guard and Claude Code's deny rules stop a direct `pass-cli` or `op` call, either token's variable, signet's folders and store items, `signet.mjs setup` and the installed key store. In Claude Code the guard hook checks them too, by the program's base name in any letter case and past wrappers, and the deny rules stay as the fallback. Their text rows (the token's variable, the folders, store items, setup and key store) match only as written, so another letter case there goes around both. A quoted program name, a nested shell, an editor tool or an unguarded harness goes around them ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **The pact's tools, for Linear (`linear-app.mjs`, when `tools` names it).** The tool connects each provider's harness to Linear as that provider's own Linear app; what it carries is the harness's business, not the tool's.
  - *Fixed endpoints:* the mint, the revoke and the bridge reach only fixed Linear URLs, follow no redirect, refuse to run with `NODE_TLS_REJECT_UNAUTHORIZED=0`, and never print a token, client id or secret but in `header`'s one line, which checks the server URL and name it is asked for.
  - *Where those checks do not hold:* a trusted project's helper command that sets the checked variables inline, and a proxy or extra certificate authority in the environment (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`), which reads the client secret and the tokens, as for gh-app-auth above. A Hardening note, not built here; PACT-194 covers `linear-app` too.
  - *No guard rules:* a session may run any of linear-app's modes. Who reaches Linear is controlled in Linear, where the owner removes an app or a user (d742).
  - *The app's identity and secret:* whoever holds a provider's Linear client secret mints tokens as that provider's Linear app, reaching every public team, until the owner rotates the secret in Linear. A minted token stays good for up to 30 days, or until the secret is rotated. Recovery for a leaked token or secret: rotate the client secret in Linear, save the new one in your password manager, and run `mint` for that provider ([linear-app](linear-app.md)).
  - *linear-app's tokens at rest:* each provider's Linear token is kept as signet's token is, in the same stores, or after `setup --store file` on Linux in clear text in `~/.local/share/the-pact-linear-app/` and the owner's backups, and in a harness's own debug or MCP log if it logs the header helper's output. Against accidents only: any process running as the owner can read them.

**Residual classes:** `Posts are public`, `Who counts as you`, and `Text steers a session` (for what a steered session sends).

- **Rules this boundary rests on (each a control):** Read every commit before a push, and every post before it is sent, for a secret or a personal detail.

- **Also accepted under `Posts are public`:**
  - *Lenses, builder files, and cloud/remote messages:* a lens can send a secret out through a post, a builder file keeps what was typed into it, and a message to a cloud or Remote Control session leaves the machine when a session sends it.
  - *`coverage`'s `jev` backend (resting on TypeSafe's place under `Scope`):* what the scan does not read reaches TypeSafe, an encoded secret and an open hole's detail included. A clone whose `origin` names a listed repo is sent as that repo, and so is a finding passed with another listed repo's folder. `TYPESAFE_API_KEY` sits in the environment of every session where it is set, and a steered session sending it or calling TypeSafe with it fits `Text steers a session`. While zero data retention is not confirmed in writing, a send through `jev` fits no accepted class and comes to the owner.

- **Also accepted under `Text steers a session`:**
  - *signet's reach:* once signet is on, a steered session can put any secret the grants of every provider you set up reach, custom ones included, across the managers they use, into a command it writes, and send it anywhere. The session folder is a live credential for about two hours that any process running as the owner can use, past signet's use log. A session that preloads code into signet's own node, or points the key store's helpers at a planted program through their environment (a loader or bus variable), or loads a planted library into the tool through the keyring package's `NAPI_RS_*` loader variables, can take an agent token itself, usable off the machine until it expires, past the log. `pass-cli run` keeps the caller's home variables, so a config file `pass-cli` reads there, if it reads one, steers the call that holds the live session. A session that swaps the `pass-cli` program makes the next `run` refuse `pass-cli/changed`; if the owner then runs setup again without reinstalling `pass-cli`, setup pins the swapped program and hands it the token. The refusal and the guide say to reinstall it first unless the owner upgraded it. Another `pass-cli` put earlier on `PATH` makes no refusal: the next setup finds it, and the path setup prints is the only check ([signet](signet.md)).
  - *1Password's token in the environment (a stated residual, accepted by the owner with an expiry on each service account, for every provider set up with 1Password, custom ones included):* for each provider set up with 1Password, its service-account token sits in the environment of every `op` call signet makes, and in the starting environment of signet's shim for as long as an `op run` command runs. The command a session runs through signet can read it from its parent in one line and print it unmasked, and so can any other process running as the owner. The shim keeps it only out of the command's own environment, against accidents. signet keeps the caller's `NODE_OPTIONS` off the shim, so a debugger port or a diagnostic report doesn't carry the token past the owner's processes. A token used off the machine reads every item the service account can see, until the owner revokes it or it expires. Nothing on the machine records that use; 1Password's own record, if the plan keeps one, is the only trail. With Proton Pass the token lives only in the login call, and the open session folder is the live credential instead, for about two hours.

- **Also accepted under `Who counts as you`:**
  - *Foreign tokens and commit emails:* a foreign token or a commit's email can read as the owner or as the owner's agent app.
  - *Providers not set up:* with `agent-identity` on, a harness whose provider has no gh-app-auth config yet (Codex or Antigravity), and Claude Code cloud, get no agent identity: their sessions write with the owner's own git and `gh` credentials.
  - *SSH remotes and URL rewrites:* an SSH remote, or a `url.*.insteadOf` rewrite in the owner's included git config, sends a push with the owner's SSH key or credential, around the app; the commit stays the bot's. The dry run warns about a rewrite of github.com addresses.
  - *User gitconfig includes and speed-bump gaps:* each agent gitconfig includes `~/.gitconfig`, so the owner's aliases and tools still load; the bot's `user`, `author` and `committer`, with signing off, come after it ([agent identity](agent-identity.md#what-it-doesnt-stop)). A session can also still write as the owner via an unguarded custom harness, non-shell harness or MCP tools, and other speed-bump gaps ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). In Claude Code and Codex a nested shell inherits the session's environment, so it carries the app. In Antigravity, a shell or wrapper the guard can't read is denied when it holds the word `gh` or `git`; a script that runs them without the word runs them as the owner.
  - *Git config keys:* a bare `git -c` on a key the `identity-git-config` row doesn't name runs: the hooks, `core.fsmonitor`, `core.gitProxy`, the editor, filter, diff, merge-driver, `gpg` and `protocol.*.allow` keys run a program, which a session can already do ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)), and git's child holds no token; `user.*`, `author.*` and `committer.*` set author fields, accepted under *Foreign tokens and commit emails*.
  - *The keyring:* the owner's own `gh` login sits in the keyring, and `gh auth token --user <owner login>` reads it. The `gh auth` rows refuse it where a shell runs it as a command. A command inside another shell's string (`bash -c "gh auth token"`), another spelling of the subcommand, a renamed `gh`, or a program that reads the keyring or Credential Manager directly reaches the owner's login, and so does any call while the hook can't start, times out or crashes. A token printed into the transcript can reach a hand-off, a record or a post, and the poster's scan doesn't see it: it refuses only the values of its own environment's variables.
  - *The printable app token:* a token `exec` hands its child carries every permission the app holds, on every repository its installation covers, for about an hour. A command the child runs can print it into the transcript, and from there it can reach a hand-off, a record, a post body, or the `gh` error line the poster prints; the poster's scan doesn't see it. The app's permissions bound what it can do, and the installation's repositories bound where it reaches. The owner grants each app its permissions and installs it on all repositories, and accepts the risk: a token that leaks carries every permission the owner granted the app and reaches every repository the installation covers, for its lifetime, bounded by those permissions and the rulesets.
  - *Antigravity's app by default:* Antigravity's app lives in gh-app-auth's default config, since Antigravity has no environment to name its own. A Claude Code or Codex session that loses `GH_APP_AUTH_CONFIG` acts as Antigravity's app, never as the owner; the state check denies its next shell call.
  - *The identity state's residuals:* the guard narrows this class against ordinary command shapes in Claude Code, Codex and Antigravity on every OS ([ADR 0216](adr/0216-agent-identity-comes-from-gh-app-auth.md)), and leaves these routes:
    - R1: a call that changes the gh config folder, an agent gitconfig or a gh-app-auth config and puts it back in the same call; the state check reads files and the hook's own environment before a call, never the call's text, so it leaves no trace;
    - R3: a renamed copy of `gh` or `git`, since the rows that read a program need its name;
    - R10: in the caller's folder, `gh`'s `git` children honour that repo's hooks, `core.fsmonitor` and `core.sshCommand` with `GH_TOKEN` set; no new reach;
    - R14: a command that changes its own environment in a way the rows don't read: cmd's `set NAME=`, a variable set inside a script file, a program that drops a key before it starts `gh` or `git`, or a launcher that rebuilds the environment. In Codex, a `-c` override or a profile, chosen on Codex's own command line or in `~/.codex/config.toml` itself, isn't read either. Each reaches the owner's login or another app. A token value written inline (`GH_TOKEN=<value> gh …`) is denied, but stays in the transcript and the shell's history;
    - behind a wrapper the rows don't read past, only the first `gh`, `git`, gh-app-auth or `git-credential-*` word is read as the program, so another program named after it in the same arguments goes past them;
    - a `-c` inside a cluster of short flags after `git clone` (`-qc <key>=<value>`) isn't read as a config setting;
    - Codex's `project_root_markers` setting isn't read: the state check looks for a project's `.codex/config.toml` only up to the first folder holding `.git`, so a project config Codex finds beyond it isn't checked;
    - Codex and the guard read `config.toml` as TOML 1.1, and the install's syntax tree reads it as TOML 1.0: a file only 1.1 accepts, such as one with a multi-line inline table, is `codex-env-unreadable` in the install, which fails closed. Both readers refuse a carriage return with no line feed through `smol-toml`, and bytes that aren't UTF-8 before it, as TOML and Codex's reader do, so neither reads a table Codex wouldn't. `toml-eslint-parser` reads a multi-line string's CRLF as LF where Codex's reader keeps it, as TOML allows either; the install takes only statements and their lines from it and edits by lines, so the bytes stay;
    - `wsl gh` and `wsl git` run inside WSL, with its own `gh` login and git config;
    - `~/.pact/identity.json`, with its digests and `programs`, sits in `~/.pact` with the pin (Open gaps): a process that rewrites it with the files it describes gets past the state check, and a planted `programs` path runs in the poster, with the owner's login for its reads;
    - the Write and Edit tools aren't hooked, so they reach `~/.pact` and gh-app-auth's configs; the state check denies the next shell call once a file it reads differs;
    - Antigravity relies on its exact forms: a program or script whose command line doesn't name `gh` or `git` runs them as the owner.

    None is new reach: before the agent identity, every session ran as the owner.
  - *Gitconfig and remote escapes:* a helper in a repository's own config, a remote URL that carries credentials, or an `http.*.extraHeader` with an auth header. The rows deny a session's `git -c` or `git config` write on those keys; a file edit, or a clone that brings them, gets past the rows. Rules alone hold those.
  - *App private key reach and workflows:* whoever holds an app's key can mint for every installation, with every permission the app holds, until the key is deleted on GitHub, and can open PRs that local sessions run and a session may merge on a checkpoint. An app token's holder can push a branch that runs a repo's existing workflows, with their Actions secrets, as any push can; with no `workflows` permission, the app can't change them.
  - *Key at rest and leak recovery:* each app's key at rest belongs to the machine: gh-app-auth keeps it in the keyring (Credential Manager on Windows, the Keychain on macOS, a Secret Service on Linux and WSL), and the install refuses an app whose key is kept anywhere else. Every store lets a program running as the owner read it without a prompt. The pact sets up no agent identity in Claude Code cloud; a key someone sets up in a cloud or remote sandbox sits off the machine. A steered session sending it out fits `Text steers a session` and `Posts are public`, and a DER key leaked as base64 escapes PEM scanners. Because a personal account keeps no record of a key's use, any leak is answered by the [leaked-key order](agent-identity.md#a-leaked-key), which uninstalls the app first to cut every live token.
  - *signet's tokens at rest:* each provider's agent token is kept in the platform's secret store through `keystore.mjs` (Credential Manager, the Keychain or a Secret Service; on Windows with Enterprise persistence, so a roaming profile, AppData folder redirection or Credential Roaming copies it off the machine, and setup says so), or after `setup --store file` in clear text in `~/.local/share/the-pact-signet/`; each session folder's key is in the OS keyring, kept by `pass-cli`. With 1Password, each provider's service-account token is kept the same way, under a store item of its own. Against accidents only: any process running as the owner can read them, rewrite `uses.jsonl`, and rewrite the pin in the store along with `pass-cli.json` or `op.json`. A leaked token is answered by revoking or renewing the agent in Proton Pass first, or by revoking the service account in 1Password first ([signet](signet.md#a-leaked-token)).

## Scope

**In scope:** the four boundaries above. A session steered by outside text stays in scope though it runs as the owner.

- **Out of scope:**
  - **The machine (excluded).** The owner's own computer, or a sandbox run on it, with every program, process, account, file, and memory made there, is excluded under Scope; a local tool's data on a user's own computer is that user's machine. A cloud session's sandbox, a service a project deploys, and that service's users' devices are not the machine (they stay in scope).
  - **Local state and trusted programs (no finding).** What starts and ends on the machine is no finding: other local accounts, unencrypted copies (the install's backups, kept-local reports, hand-off notes), a program already running as the owner that nothing in scope started, supplied, or steered, and loss of work with no attacker. The programs, processes, and agents the owner starts there, sessions and lenses included, are trusted: the pact guards against their mistakes, not their turning hostile, unless outside text steered them, which stays in scope; a check against a mistake needn't hold against an attacker.
  - **Cloud sandbox copies (excluded).** In a cloud session, unencrypted local copies (the install's backups, kept-local reports, hand-off notes) sit in Anthropic's sandbox and are excluded under Scope, though code that reached the sandbox from outside stays in scope.
  - **Machine host controls on derived outside input.** What the machine makes from outside input stays outside input (in scope). The machine's antivirus, account isolation, and disk encryption hold it at the host level.
  - **Edits and external providers (excluded).** Excluded under Scope: the owner's own edits and account edits in the browser; Claude Code with Anthropic's models and servers, Codex with OpenAI's, Antigravity with Google's, and GitHub; TypeSafe, as a provider the user chose, like Anthropic, while zero data retention is confirmed in writing; Linear, as the owner's issue tracker, which receives each provider's Linear app credentials at each `linear-app` mint and its token on every connector call; Proton Pass, when the owner sets up a provider with it, which receives each signet use's reason and references (its agent monitor records each `run` as an `ItemRead` with the reason) and the agent identities in the owner's own account by design (`pass-cli`'s telemetry is not documented); 1Password, when the owner sets up a provider with it, which receives each provider's service-account token on every call, the items each `run` reads, and the device and client details `op` sends, but no reason, since signet sends it none (whether it keeps a record of the service account's use on every plan is unverified; `op`'s telemetry is not documented); and the provider of a synced or backed-up copy, Windows' roaming of Credential Manager items included (a roaming profile, AppData folder redirection or the domain's Credential Roaming, read by that server's or domain's administrators and backups and by every machine the user signs in to; setup's `NOTE:` line says so), though [install.md](install.md)'s rule to never sync, share, or commit the backups folders still holds. While zero data retention is not confirmed in writing, a send through `jev` fits no accepted class and comes to the owner.

**Root of trust:** the owner's GitHub account and the owner's private issue tracker account (whoever controls either counts as the owner, and so do whoever and whatever the owner admits to that tracker), plus each pinned agent app's private key for code (its holder's PRs count as insiders' code, and recovering the owner's account does not revoke it). The key is gh-app-auth's keyring item, which any process running as the owner can read.

## Accepted threat classes

```mermaid
quadrantChart
  title Residual risk by class, judged not measured
  x-axis Unlikely --> Likely
  y-axis Minor --> Severe
  quadrant-1 Act now
  quadrant-2 Guard closely
  quadrant-3 Accept
  quadrant-4 Watch
  Text steers a session: [0.56, 0.86]
  Who counts as you: [0.40, 0.82]
  Posts are public: [0.80, 0.75]
  What you install and CI run: [0.22, 0.92]
  The pact gets loosened: [0.45, 0.76]
  Review rests on rules: [0.62, 0.64]
  A session takes checkpoints alone: [0.45, 0.70]
  Pinned design-system code: [0.12, 0.55]
  Agents share your OS user: [0.50, 0.88]
```

Each "Also accepted" item above details what the class it names covers; it is not a class of its own. No class accepts the failure of a control that works without the session's cooperation (the harness's prompts and deny rules, the poster's refusals for a post sent through it): bring it to the owner.

- **Text steers a session.** Any text a session or lens reads can move it, in auto mode before the owner sees it, to take a step the rules keep for the owner, raw `gh` posts past the poster included, or steer its checkpoint picks (A session takes checkpoints alone).
- **A session takes checkpoints alone.** A session takes each checkpoint, a call the rules keep for the owner, as its own logged pick, open security picks included, on words from any prompt or replies it can't tell from its starter's, and nothing waits except the cleaner's override rule.
- **What you install and CI run.** Plugins and skills, this repo's publisher, bootstrap and release job's token, a trusted mise config, a program a clone supplies by bare name, the pinned llama.cpp build, a decision model of one of two pinned variants, the type checker's and the Markdown linter's pinned npm packages, CI's keyring packages from Ubuntu's archive, gh-app-auth at its pinned release, and the gate's unscanned test files run with the owner's rights or a write token.
- **Pinned design-system code.** The owner's design system is inlined into Scriptorium at a pinned commit and runs with the page's powers, a folder the owner grants included, and a re-pin is reviewed like any change, with no security pair of its own.
- **The pact gets loosened.** A steered session can leave a foothold that later sessions or installs load, or install a commit unprompted, and a configuration, a project's lists or a builder file can rewrite the security defaults or add agents.
- **Review rests on rules.** No test runs a lens, the gate's tests are ordinary code, and work that publishes or handles credentials can run below the thorough tier.
- **Posts are public.** Reports, step logs, fix work for a reported hole and a session's own posts stay public, except on the owner's private issue tracker (`docs/agents/issue-tracker.md`), and can carry a secret, a personal detail, a revealing path, hidden characters, or a secret or hidden character in a page-only form the poster's copies don't read.
- **Who counts as you.** Every session posts as the owner, or as a pinned agent app and can still write as the owner by the routes above, while an app's key holder counts as the owner for code, and a session holding the owner's git or `gh` credentials can make a stable tag directly on GitHub. A lead can move work through its sessions, the record doesn't show who made a call, the poster's edit checks catch accidents only, and the author checker trusts a clone's `origin` by its path. The owner's own credentials a session can read, and how an agent identity is treated, are under `Agents share your OS user`.
- **A push runs outside the sandbox.** Codex's and Antigravity's git push, fetch and pull run outside their sandboxes as the owner's OS user, so hooks they run do too, and so does a program a git config key names for them, such as `core.gitProxy`, `core.editor` or `sequence.editor`, set by an earlier command inside the sandbox. A pre-push hook in a repository the agent made itself inside the sandbox, whose `.git` that sandbox doesn't keep read-only, runs outside it on the next push. The owner chose this over a prompt on every push, and over turning git's hooks off for the agent, which would turn off the owner's own.
- **Agents share your OS user.** Every session and agent runs as the owner's own OS user, so it can read what the owner can on disk: the owner's own `gh` login, git credentials, SSH keys and browser cookies, besides signet's and the apps' tokens (`Key at rest`). The agent identities (the GitHub app, Linear app and password-manager accounts each provider acts as) narrow what a session posts and acts as; they don't narrow what it can read. The owner treats an agent identity as a person's identity, on zero trust and least privilege: each identity gets the least grant it needs, an expiry where the provider offers one, and an off-machine record to notice misuse, and a leak is answered by revoking it. A session steered into misusing one (`Text steers a session`) is defended against as a person is against phishing and other social engineering: pretexting, impersonation, a planted link or file, an urgent request from a source that seems trusted. Running the agents under a second OS user that holds only the agent accounts, with no access to the owner's, adds a boundary at the OS user; that is the person's choice, never a pact default, and the pact adds no guard, check or install step for it.

## Open gaps

- No setting yet for trusted accounts on a team repo.
- The poster's edit checks read the source text, not GitHub's rendered page.
- `~/.pact` is outside Claude Code's protected paths, and no ask rule covers it. It holds the pin, the identity record (`identity.json`) and the agent gitconfigs.
- Not yet the owner's: the type checker's packages, as a widening of `What you install and CI run` (PACT-153, [ADR 0184](adr/0184-the-type-check-holds-todays-complaints-as-a-baseline.md)).
- Not yet the owner's: `esbuild-wasm` in the builder kit, as a widening of `Code that runs` (PACT-320, [ADR 0218](adr/0218-the-scriptorium-page-script-is-bundled-with-esbuild-wasm.md)). The kit runs it on every page build. It is prebuilt WebAssembly that no one here reads as source, and the no-`.node` check does not review it. It has full file-system reach in its own `node` process, and its output becomes page code that the policy hashes and trusts. It reads the root's modules and the `package.json` files above them. It writes nothing, sends nothing by design, and never sees the builder file, presets or machine data. The `node` it starts is Node's own: the build puts Node's folder first on PATH and the root as the working folder, and restores both afterwards.
- Not yet the owner's: the Markdown linter's packages, the same widening (PACT-316).
- Not yet the owner's: CI's keyring packages, the same widening, taken as the lead's pick (PACT-322, decision 436).
- Not yet the owner's: PACT-105's other class widenings and placements; treat each as open ([ADR 0173](adr/0173-the-threat-model-takes-codex-and-antigravity.md)).
