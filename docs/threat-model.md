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

The full guide is the review procedure's Threat model section ([`~/.pact/review.md`](../pact/review.md)). [`SECURITY.md`](../SECURITY.md) says how to report a hole.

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
  - *Claude Code:* permission prompts do not hold in auto mode or under `bypassPermissions`. Its auto-mode classifier is skipped when an installed mod approves a call. Folder trust asks once and stops holding once the owner trusts the folder. The pact's overlay sets auto mode as the default.
  - *Codex:* its sandbox and approval policy do not hold under full access. Its approval also does not hold under `codex exec` (which runs at `never`) or for an MCP tool whose server marks it read-only. On native Windows, its `unelevated` sandbox with network off let a raw loopback connection through when probed on 0.159.0.
  - *Antigravity:* its permission settings do not hold under auto-proceed.

- **Harness, installed by the pact.**
  - *Cleaner rules (off by default, active only while `cleaner` is on):* deny rules cover raw `git worktree remove`, `git branch -d`, `-D`, and `--delete`, and an ask rule covers `cleaner.mjs remove --override`. Deny rules are speed bumps that another spelling gets past; the ask rule is bypassed by `bypassPermissions`, a mod, or another spelling. No rule covers a raw `claude rm`: under the trusted-machine class the owner took that rule out. In Claude Code its auto-mode classifier is what stands before it; in Codex under full access and Antigravity under auto-proceed, nothing does ([ADR 0188](adr/0188-claude-rm-is-not-denied.md)).
  - *Cross-harness guard hook (`cleaner`, `signet` or `agent-identity`):* runs before shell commands in Codex and Antigravity (for each switch) and in Claude Code (`PreToolUse` on `Bash|PowerShell|Agent` when `signet` or `agent-identity` is on; on `Agent` it only refuses a lens call that names a `model`). In every harness it denies what the cleaner's and signet's deny rules deny, and an ask rule asks in Claude Code (as Claude Code's own ask does, which `bypassPermissions` skips), prompts in Antigravity (`force_ask`) and denies in Codex. An identity deny wins over an ask rule in the same command. In Claude Code with the gh environment installed, the hook also runs the gh and git checks (`What leaves the machine`) before a call that holds `gh` or `git` as a word.
  - *Agent-identity guard (`agent-identity` on, provider pinned in `~/.pact/github.json`):* two parts.
    - *The identity rows (every harness, while `agent-identity` is on):* rows in `rules.json`, judged by the hook. None becomes a Claude Code deny rule. They refuse only what changes who `gh` or `git` acts as, or hands out a credential:
      - `git -c` and `git config` writes on `credential.`, `url.`, `http.`, `include`, `remote.`, `branch.`, `alias.`, `core.askpass` and `core.sshcommand` (a `gh-app.mjs git` call's git arguments included), and `git --config-env`.
      - `gh auth` `token`, `login`, `logout`, `switch`, `refresh`, `setup-git` and `git-credential`, and `-t` anywhere after `gh auth`, in any short-flag cluster and inside `--show-token`.
      - a `gh config` call naming `oauth_token` (`gh config get oauth_token`), which `gh` reads from the keyring, so on the owner's config it prints the owner's token.

      The `gh auth`, `oauth_token` and `--config-env` rows meet a command whose program, past its wrappers, is `gh` (or `git`), and text the shell runs counts as one: a `$( )` or backtick, in double quotes too, an `@" "@` here-string, and a heredoc whose delimiter isn't quoted. Text the shell doesn't run doesn't count (single quotes, an `@' '@` here-string, a quoted heredoc, a pattern, a string handed to a program), and neither does a command inside another shell's string (`bash -c "…"`, `cmd /c`). No row reads a change to the environment: the env rows were deleted (PACT-258, under `Who counts as you`).

      `identity-keystore` is not one of these rows: it is an agent-identity rule in every harness, named with the key store.
    - *The identity parser (where the gh environment doesn't hold):* denies plain `gh` writes on owner repos, account-scoped `gh` writes, and `git` override or unset attempts on any GitHub repo. In Codex and Antigravity it intercepts plain `git` writes to any GitHub repo missing `GIT_CONFIG_GLOBAL`. It runs beside the rows for each harness `rules.json`'s `ghEnv` doesn't record: Codex and Antigravity. Codex shells get the gh environment where a codex app is pinned, but `ghEnv` records a harness only where its hook is measured to see the values (PACT-254 C10), so the parser runs there beside it.
    - *Where the gh environment holds (`ghEnv` records the harness: Claude Code, on every OS):* no parser runs, and the deny-list above replaces read and write sorting (PACT-259). A plain `gh` call, a write included, runs as the app through the shim, and a chained `git` write runs with the app's gitconfig. The hook's state checks still refuse a call holding `gh` or `git` when the hook's own environment (the session's, never a change the call itself makes), the gh config folder or the pinned gitconfig isn't what the install wrote, so the record alone never turns the parser off; an old record's `true` reads as Claude Code alone. Checks that live only in the parser don't run there: the `gh-app.mjs git` wrapper checks below (Node flags before the script, a planted script path, a provider other than the caller's, a tainted `HOME` or `USERPROFILE`), and the lazy `github.json` read that fails closed `pin`. So a Claude Code session's `gh-app.mjs git --provider codex -- push` pushes as the Codex app where Codex is pinned, and Node flags before `gh-app.mjs` run code beside the app key, which a session's code could already reach; `gh-app.mjs`'s own `checkGitArgs` still refuses credential subcommands, `git config` writes and its override keys.
  - *Antigravity `git` rewrite and `gh-app.mjs git` behavior:* on eligible single simple `git` `run_command` calls in Antigravity, `antigravity.mjs` emits `decision: "force_ask"` paired with `overwrite.CommandLine` routing through `node <literal-gh-app> git --provider antigravity -- <git args>` (never `allow`). It returns `deny` on compound, wrapped, or overridden commands, `manage_task` (`send_input`), and `send_command_input`, and Codex returns `deny`. `guard.mjs` unwraps `gh-app.mjs git` unconditionally for table rules and, where the parser runs, fails closed on Node flags before the script, planted script paths, mismatched providers, tainted `HOME`/`USERPROFILE`/cleared environments, config overrides, `credential`/`credential-*` subcommands, and non-read-only `git config` calls. `gh-app.mjs git` enforces the same option/override/credential/`git config` refusals in depth, resolves `git` on `PATH` via `realpath` skipping `cwd`, starts from `cleanEnv`, and strips `GIT_*` override, trace, execution, `SSH_ASKPASS`, `NODE_OPTIONS`, and fallback variables. Always-Allowing `gh-app.mjs git` in Antigravity still carries `git`'s own subcommand execution reach (`rebase -x`, `bisect run`, `submodule foreach`, and `-c core.editor` or `-c sequence.editor` naming a program). Antigravity's rendered rules embed the owner's literal home path (including OS username) for prefix-matched tool commands; the dry run warns without printing the path, and the owner approves it at apply. Whenever Antigravity's guard is installed, it also denies compound shell commands invoking `gh-app.mjs` or `poster.mjs` as a UX/prompt-avoidance nudge (not a security boundary) so each call stays unchained and matches single-command allow rules.
  - *Speed-bump boundary and hook limits ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)):* the guard catches ordinary command shapes and session mistakes, not arbitrary-code-execution antivirus or obfuscated shell polyglots (`bash -c` wrappers, `gh api repos/<stranger>/<repo>/forks`, nested subshell tricks, or polyglot quote tricks) on trusted local shells. The gh and git checks match words, and the identity rows read a command's program, so another spelling, a variable holding the word, a nested shell's string, or a renamed program goes past them. The identity rows read past `&`, `call`, `.`, `env`, `time`, `timeout`, `mise` and `npx`, and read the whole command as text where they can't read past one (`env -S`) and behind the wrappers they don't read past (`sudo`, `nohup`, `exec`, `command`, `xargs`, `iex` and the like); another launcher (`find -exec`, `Start-Process -ArgumentList`, a program's spawn), text handed to a shell or `eval` to run (a quoted heredoc or pipe into `bash` or `pwsh`) go past them; a redirection between `gh` and `auth` is read past. The hook denies on an error it catches (and fails closed with `pin` on a symlinked, oversized, or malformed `github.json` during a candidate `git` or `gh` call). It lets a call through if the hook cannot start (on Windows, missing `cmd.exe` or launcher, since the launcher denies a missing `node`; off Windows, a missing `node`: with Claude Code's gh environment the hook names the install's Node by full path, as the `PATH` snapshot names it with its link unresolved, so a later `PATH` change doesn't stop it, but a version manager removing the Node it names (`nvm uninstall`, `mise prune`, a Homebrew upgrade when the snapshot named a versioned folder) does, with no report, until the next apply), times out, crashes past startup (off Windows), or faces another spelling or nested shell wrapper. In Codex, it misses text typed into a running shell (closing that via `features.unified_exec_tty=false` would disable every interactive terminal session, so the pact does not set it) and runs only after the owner trusts it in `/hooks` (which never re-checks edits to its script or rules). In Antigravity it judges text typed into a running program. In a harness the owner describes, nothing verifies the guard runs.

- **The pact's tools.**
  - *Cleaner:* removes with fixed `git` commands and keeps what `git` keeps. The one exception is a worktree whose submodules are settled ([ADR 0189](adr/0189-the-cleaner-forces-git-past-a-settled-submodule.md)): the cleaner reads it itself, then passes git's `--force` once. It cannot tell whether the owner agreed, so a rule makes each removal a checkpoint (the session's own logged pick). A removal that gets past the deny rules meets only the classifier, and a forced removal of anything else rests on the cleaner's printed override rule ([ADR 0151](adr/0151-the-cleaner-forces-only-on-an-override-tag.md)).
  - *Install and builder scanners:* check the files they take (rules, agents, edit blocks, and `.pact/workflows/` playbook files) for hidden and control characters and path traversal, not wording.
  - *Tracker author checker (`gate/tracker-authors.mjs`):* reads who wrote what when GraphQL is refused, and trusts a clone's `origin` by its path. With an agent app pinned, it also checks the pin and counts that app's PR as insiders' code.
  - *`coverage` answer check:* bounds what its answer and hint carry so only a number from `0` to `1` for each id it sent counts.
  - *No injection detector:* no detector for injected wording is built ([ADR 0150](adr/0150-text-steering-is-accepted-and-no-detector-is-built.md)).

**Residual classes:** `Text steers a session`, `A session takes checkpoints alone`.

- **Rules this boundary rests on (each a control):**
  - *Whose text counts (`docs/agents/issue-tracker.md`, and `docs/agents/agent-apps.md` while an agent app is pinned):* governs pull request text, GitHub issue text until the repo's lock ticket closes its issues (after which GitHub issue text is outside text whoever wrote it), and the owner's private tracker.
  - *Checkpoint rule:* steps the rules keep for the owner (a merge, anything made public or sent beyond the record, a deletion nothing can restore) are the session's own logged pick, reviewed after, with no wait except the cleaner's override rule.
  - *Easy-asks rule:* covers two named local steps that no one holds (a head-chef lead in Auto mode included), and never covers an install apply, `mise trust`, a loosened control, a secret, a change of identity, or a send off the machine.
  - *Install apply and `mise trust`:* wait for the owner's word in chat.
  - *Stop and removal rules:* as listed above.
  - *Spec-change rule:* a change that loosens the cleaner's checks or the pact's deny rules is a spec change.

- **Also accepted under `A session takes checkpoints alone`:**
  - *Checkpoint log:* the session that took the pick writes the log, and the owner checks it against GitHub's history. Corrections undo only what can be undone, never what was published or sent. A session's own design pick, reviewed after, can decide what a change stores, logs, or sends; a secret or personal detail in it still fits no class (step 5) and meets the read before a push or post.
  - *Public security picks:* an open security pick is logged, flagged big, in the work's record on the project's issue tracker, where readers of a public tracker can read it.
  - *Decision model and `coverage` steering:* outside text can steer how a finding is framed, a decision model's numbers via a caller's `state` (its placement call bounded by the session's own), any `coverage` backend's numbers, and `coverage` hint states and names via outside text in a finding or entries file (ids included); the owner reads it as a hint.
  - *Starter relay and usage limits:* what a session's rules would tell the owner reaches them through its starter. Usage holds only as a rule, and only while a limit is set.
  - *Prompts, goals, and compaction:* Claude Code permissions may read a start prompt as the owner's ask. A session started under a goal acts on its starter's reply, its start prompt's word, hand-off notes after a compaction, or a reply it cannot tell from its starter's.
  - *Antigravity command self-invocation:* an Antigravity session can start an owner-typed command itself (past the skill's `disable-model-invocation` switch) via a read tool, a shell read, or a child `agy` run. As a result, the record can show `make-it-so`'s yes (open security picks included) that the owner never gave, or end work with `finis`. No rule or control stops that passing for the owner's word on an install apply or `mise trust`.

### Code that runs

**Crosses:**
- plugins and skills
- this repo's publisher
- CI actions and dependencies, the type checker's npm packages and the Secret Service programs from Ubuntu's archive among them
- `mise` configs
- a program a clone or version pin supplies that runs by bare name
- the pinned design system inlined into Scriptorium
- with `clef` on, a `llama.cpp` build and a model of one of two pinned variants, fetched at setup and run with the owner's rights
- the pact's `npx` bootstrap and the release clone it makes, run before any dry run
- the guard, before each shell call in Claude Code (when `signet` or `agent-identity` is on), Codex, and Antigravity, and in Antigravity before typed input
- plain-text `.git/config`, `gitdir:`, `commondir`, and `config.worktree` files read from clones by the guard and by `gh-app.mjs` (the `origin` of the folder a shim call runs in)
- with the gh environment installed (Claude Code, and Codex where a codex app is pinned, on every OS), the `gh` shim (`~/.pact/gh-shim/gh` and `gh.ps1`) before each plain `gh` call, and the real `gh` at the path recorded in `~/.pact/gh-path.json`
- where the gh environment holds, installed `gh` extensions, run through the shim with an app token minted for one repo
- the release job's token

**Controls:**

- **GitHub.**
  - *Tag rulesets:* on every tag except `v1.*.0-beta.*`, only the repository admin (the owner) can create a tag. On every tag, with no bypass, none can be updated, deleted, or force-pushed.
  - *Beta exception and failure conditions:* beta tag names stay open, so anyone with write access can make one npm reads as stable (such as `v1.2.3+x.0-beta.1`) or one on an unreviewed commit (`--channel beta` accepts it, while promotion refuses unless its commit is on `main`; accepted with a change merged to `main`). The rulesets do not hold until created, or while the owner edits or disables them. A session holding the owner's git or `gh` credentials counts as the owner there and can make a stable tag directly on GitHub (accepted under `Who counts as you`).
  - *Workflows, Dependabot, and CodeQL:* all four workflows pin actions to full commit SHAs. Dependabot runs weekly action updates with a 14-day cooldown and security updates, and CodeQL runs through `codeql.yml` (default setup is not configured). They hold for what the pins and queries cover; every update is a PR read like any change.

- **The pact's tools.**
  - *Workflow test allow-lists (`gate/tests/workflow.test.mjs`):* holds all four workflows to no `pull_request_target`, no secret, no deployment environment, and read-only tokens except one exact allow-list each on `codeql.yml` (`security-events: write` in one job, skipped for Dependabot), `claude.yml` (`id-token: write` and caps, with no key in the repo), and `release.yml` (`contents: write` in one job with no checkout, the sole use of `workflow_run`).
  - *Claude workflow OIDC WIF (`.github/workflows/claude.yml`):* the Anthropic Console's federation rule bounds who receives an Anthropic token; the job's guard, the action's actor check, and Anthropic's workflow validation bound who receives the Claude job's write token.
  - *Automated beta tagging (`.github/workflows/release.yml`) and owner stable promotion (`gate/release-promote.mjs`):* `release.yml` tags only this repo's `main` tip as a beta after `gate` passes a push there while `PACT_RELEASES` is `on`. A stable tag comes only from the repository admin running `node gate/release-promote.mjs` under their own account and naming a beta on `main`.
  - *Type checker packages (`typecheck/`):* `npm ci` takes only the versions and hashes in `typecheck/package-lock.json` and runs no install script, and a gate test holds each entry there to its own name and version on npm's registry, and the folder to its four files, so no second lock file or npm setting comes with it. The test holds only while it is itself unchanged, and not for a local run before CI. In CI they are fetched last in the `gate` job, after the dry run and the suite, on a read-only token with no secret; `workflow.test.mjs` holds those lines and their place. The 14-day age of a new pin is a rule only.
  - *Secret Service programs (`.github/workflows/gate.yml`):* after the dry run and the suite, the `gate` job fetches `libsecret-tools`, `gnome-keyring` and `dbus` from Ubuntu's signed archive, then runs only `gate/tests/gh-app-store-linux.test.mjs`, on a read-only token with no secret; `workflow.test.mjs` holds those lines and their place. A bad package runs as root on the runner and can fake that one file's result and the type check's after it, never the suite's or the dry run's, which have already run. The athanor image takes the same programs from Debian's archive when it is built.
  - *Workflow test limits:* `workflow.test.mjs` refuses `#`-line expressions, `secrets`, and deployment environments, though a read split across lines or an oddly spelled job token can pass. It holds only while the test itself is unchanged; a change to it is read like any change.
  - *Bootstrap and launcher path-safety:* the `npx` bootstrap takes only an exact release tag (stable unless asked) and checks the clone's head (keeping the clone consistent, not intact; npm picks the bootstrap, so tag rulesets decide it). Neither the bootstrap's `git` nor the guard hook's `node` (`claude.mjs`, `codex.mjs`, and `antigravity.mjs` — via Windows `.cmd` launchers using `cmd.exe /d /c`, `NoDefaultCurrentDirectoryInExePath=1`, and cleared `NODE_OPTIONS`, or POSIX `/usr/bin/env -u NODE_OPTIONS node` for `claude.mjs` and `env -u NODE_OPTIONS node` for `codex.mjs` and `antigravity.mjs`) is ever taken from the working folder.
  - *Plain-text `.git` readers (guard and `gh-app.mjs`):* to scope a write to its repo (any GitHub repo for `git`, the pinned owner's repos for `gh`), the guard reads `.git/config`, `gitdir:`, `commondir`, and `config.worktree` directly as bounded plain text and spawns zero `git` subprocesses in `cwd`. `gh-app.mjs` keeps a copy, `originRepo`, to find the `origin` of the folder a shim call runs in. In both, reads are capped at 1 MiB (`GITCONFIG_MAX`, through `readBounded`); each part of a path is checked with lstat, and links, junctions, and UNC, network, device, drive-relative and drive-less paths are refused (`resolveNoSymlinks`); and no `git` is spawned. `originRepo` also refuses as `repo/unknown` an `include`, an `includeIf`, a `url.*.insteadOf` or `pushInsteadOf`, more than one `remote.origin.url`, or an `origin` that isn't a `github.com` URL of a form in `ORIGIN_URLS`. The guard's copy stays while its identity parser runs.
  - *Recorded `gh` (`gh-path.json`):* setup and refresh record the real `gh`. On Windows the record is `gh.exe` only. The search (`findGh`) skips empty and relative `PATH` entries, folders inside the working folder, and folders holding the shim's marker (`.pact-gh-shim`). It does not hold against a planted path: `gh-path.json` sits in writable `~/.pact`, as the pin does, and at each use `recordedGh` checks only that the record is an absolute path to a regular `.exe`, not a link and outside a marker folder (the working-folder skip applies to the search alone). The recorded `gh` also runs as the owner, through `ownerRead` with `ownerEnv`, at each pin check (`checkPin`: a mint cache miss, `status`, refresh, the poster and the author checker), so a planted path runs a program of the session's choosing with the owner's login. That is accepted under `The pact gets loosened`; a SHA-256 pin on the record is a Hardening note, not built.
  - *Scriptorium CSP (`builder/build.mjs`):* sets `default-src 'none'` and `connect-src 'none'`, blocking network loads and connections (not navigation, pop-ups, or writes into a folder the owner grants it); each pin is held by hash.
  - *This repo's hooks:* `.claude/settings.json` (Claude Code) and `.agents/hooks.json` (Antigravity workspace hooks) run `.claude/hooks/athanor-guard.mjs` by bare `node` (with `||exit 0` and case-insensitive `.agents/` path resolution to avoid `.agents/.claude/` shadowing or `../.claude/` parent escape, without stripping valid `NODE_OPTIONS` or disabling Windows working-folder lookup). Held by `.agents/` holding only `hooks.json` (pinned in a gate test) and the checkout and read-closely rules on `.agents/`, `.claude/settings.json`, and `.claude/hooks/`.

- **The decision model, when on.**
  - *Pins and transport:* a pin table (fixed repos, one per variant; per-file size and SHA-256 checked before keeping) and fixed `https:`-only redirect hosts.
  - *Archives and macOS binary check:* archive readers write only pinned names, and a pin-time Mach-O check requires thin arm64 with no flags.
  - *Process isolation and loopback listener:* fixed working folder and environment (on macOS, also `TMPDIR`, a per-user `0700` folder); listener `Host` and `Origin` checks block web pages, and the listener takes no token (so any program on the machine may call it); answer validation passes only numbers and the caller's keys.
  - *Rule-only controls:* 14-day-old pins (the Hub's date, which a git push sets) and the security pair's read of each pin PR ([ADR 0166](adr/0166-a-pinned-download-is-at-least-14-days-old.md)). Setup's kept files belong to the machine.

- **Harness.** Folder trust and permission prompts, as under `Text into a session`.

**Residual classes:** `What you install and CI run`, `Pinned design-system code`.

- **Rules this boundary rests on:** A pact rule holds back trusting a project's `mise` config until the owner says so in chat.

- **Also accepted under `What you install and CI run`:**
  - *`npx` and npm cache:* typing the `npx` command trusts GitHub and the tag rulesets, and npm may reuse a cached copy.
  - *Release job token and ruleset timing:* the release job's `contents: write` token while the job runs (and any change merged to `main` that uses it) can create a beta tag or push a branch no ruleset covers, and before the tag rulesets exist can also make a stable tag or move or delete a tag.
  - *gh extensions through the shim:* where the gh environment holds, an installed `gh` extension runs through the shim with a token minted for one repo, the write set for a call the shim doesn't read as a read, which the extension's code can send where it sends. Installing one is the owner's by rule, held by a speed bump, not a control: the shim refuses `gh extension install`, and `gh.exe` reached past the shim carries the placeholder login, but a clone or folder written into `gh`'s extensions folder installs one with no `gh` call.
  - *Upstream pins, plugins, and unscanned tests:* pinned plugins send what they send by design; the gate's test files are not scanned; the code-scanning token can read and dismiss alerts on `main`.
  - *Type checker packages:* TypeScript is a prebuilt program no one here reads as source. A bad release that passes the age rule and review can fake the type check's own result in CI, and runs with the owner's rights where a session runs the check on the owner's machine.
  - *Secret Service packages:* the `gate` job takes `libsecret-tools`, `gnome-keyring` and `dbus` from Ubuntu's archive unpinned, after the dry run and the suite; a bad one runs as root on the runner and can fake the keyring test's and the type check's results (accepted by the owner, PACT-37).
  - *Local decision model binary and weights:* a bad build or model that passes the age rule and review runs with the owner's rights, and a crafted model could exploit a parser bug.
  - *Claude GitHub workflows:* a Claude run started by an allowed actor reads anyone's text, which can steer the run and the Claude app token it can read up to a merge on `main`, or leak that token or an Anthropic token publicly past its caps (both accepted). A PR's edited `claude.yml` runs on a review comment with its own steps, the repo's secrets, and an Anthropic token, but no app token. Until the owner pins and scopes the federation rule, any workflow of the owner's can mint an Anthropic token ([spec 0006](spec/0006-claude-workflows-wif.md) W5 has the rest).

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
  - *Install apply and `mise trust`:* wait for the owner's word in chat.
  - *Merges:* a merge is the session's own logged pick, reviewed after; Claude Code's prompts and classifier and the ruleset's checks stop one.

- **Also accepted under `Review rests on rules`:**
  - *Base trust, table check, and product secrets:* a read-only lens takes the base on trust; the table check does not pair a state word with a disposition; a product's leaked secret is no security finding by itself.
  - *Codex and Antigravity lens reach:* a Codex or Antigravity lens is read-only by instruction alone and can read and send what the owner's account can, keys included — accepted under the trusted machine with outside text held as data and no network block (what a steered lens sends out fits `Text steers a session`).
  - *Codex lens `git` reads:* a Codex lens may read with `git`, which runs a program named in a `.git` folder's config when that folder came from outside rather than from a clone the lens made (accepted in [spec 0007](spec/0007-harness-agnostic-pact.md)).
  - *`review.md` tree check:* catches a lens's mistakes, not a hostile lens ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). It detects changes only to the work tree and git's hooks, `info`, `HEAD`, this work tree's refs and branch, the config keys that run programs, index entries, and half-done merges — not git's objects, other branches and tags (reported, not counted, since other work trees change them), cached index trees, writes elsewhere, reads, sends, or later writes by a process the lens left running — and restores nothing. A lens that forges the second run is accepted under `Review rests on rules`.

- **Also accepted under `The pact gets loosened`:**
  - A project install tightens Claude Code alone (not Codex or Antigravity), and a hand-made or old copy loads beside the pact until a person removes it.

### What leaves the machine

**Crosses:**
- posts, pull requests, and comments on the tracker
- messages to cloud or Remote Control sessions
- an account whose token a session holds, and an agent app's installation token
- anything else a session sends off the machine: a push, a fetch or search (`clef setup --yes`'s requests), or a connector call
- a Codex or Antigravity session's context sent to OpenAI or Google (the rules, pins, private tracker text, hand-offs, private code, and any secret or personal detail it reads among them)
- with `signet` on, for each provider set up with Proton Pass: each use's reason and the items it used, sent to Proton Pass, and each provider's agent token, sent to Proton Pass at login
- with `signet` on, for each provider set up with 1Password: its service-account token, sent to 1Password on every `op` call, the items each `run` reads, and the device and client details `op` sends; each use's reason stays in signet's local log
- with `linear-app` on: each mint sends a provider's Linear client id and secret, through signet, to Linear's token endpoint, a mint that replaces a token, a mint that is refused, and `forget` send the token in question to Linear's revoke endpoint, and every Linear connector call sends that provider's Linear token to Linear's MCP endpoint
- with `coverage`'s `jev` backend chosen for a repo: that repo's security findings (as their headline and evidence) and threat-model entries sent to TypeSafe (a finding can carry private code, private-tracker text, a path, and a secret or personal detail the scan doesn't read)
- with the gh environment, an install apply runs `gh-app.mjs refresh`, which reads GitHub as the owner, through the `gh` it finds and records, and as the app; the owner's word on the apply approves it

**Controls:**

- **GitHub.** Secret scanning and push protection on the repo match known token shapes, and a pusher can override them. An agent app's permission and repo lists bound every token it mints, and `main`'s ruleset holds with no bypass actor. These limits do not stop a pushed branch from running a workflow with that repo's Actions secrets because the app keeps Workflows write.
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
  - *Scoped installation tokens (`gh-app.mjs`):* narrows each token it mints for use to one repo and a permission set, for any repo an installation of the pinned app covers (found through GitHub's API). Where none covers it, `git-credential` answers with the owner's own credential to whatever asks it, so a session can read that credential for any such repo (a made-up one included). There the poster, `gh` mode's `-R` entry and every `gh`-mode write refuse, and a read through the shim runs with a `metadata: read` token narrowed to one repo of the owner's installation (a public one when the first hundred listed hold one, else a private one, whose name and metadata a session can then read), found by a short-lived installation-wide `metadata: read` token used for one listing call and revoked. A read through the shim that names no repo, from outside any clone, also takes that anchor's token. A `gh` call's `--jq` or `--template` can read `GH_TOKEN` from its environment, so withholding the token from output catches accidents only; the token stays narrowed to one repo. A host taken from a positional argument or an alias gives the same reach, accepted under `Text steers a session`. The poster's tokens can write issues and pull requests; the one that opens a pull request can also read the repo's contents, and none can write them.
  - *Cache and accident-only limit:* a remembered "not installed" lasts ten minutes, unchecked against the pin; a planted one sends a git write out as the owner. It holds against accidents only: any process running as the owner can read the key or ask git's helper for a token.
  - *Pin verification:* setup, refresh, the poster, and the checker check the pin against GitHub's records (the app's id, owner and events, the bot, the owner). The app's permissions are the owner's to change and are not compared, so a key holder's reach follows whatever the owner grants the app. That does not hold against a process that edits both the pin and the code that reads it. A session gets the check only through `status --provider <provider>` or `refresh`.
  - *Cross-harness guard (`guard.mjs` via `claude.mjs`, `codex.mjs`, and `antigravity.mjs` under `agent-identity`):* in every harness the identity rows run, and in Claude Code where the gh environment is installed, the hook's gh and git checks too (`Text into a session`, and below). The identity parser runs for each harness whose gh environment `ghEnv` doesn't record, and not where it does. The parser enforces `identity-gh` and `identity-git` speed bumps for pinned providers — denying plain `gh` writes on owner repos and account-scoped `gh` writes (explicit-login assigning runs through `gh-app.mjs gh --provider <provider>`), denying `git` override or unset attempts on any GitHub repo across all three harnesses, and in Codex and Antigravity verifying `gh-app-<provider>.gitconfig` is a regular non-symlink file and denying (or, on simple Antigravity `run_command` calls, rewriting `CommandLine` with `GIT_CONFIG_GLOBAL` and `GIT_TERMINAL_PROMPT=0` under `force_ask`) when `GIT_CONFIG_GLOBAL` is missing or overridden. Where the parser runs, `github.json` is read lazily only on candidate `gh`/`git` calls (capped at 64 KiB, failing closed `pin` on symlinks or schema mismatches) and never interpolated into `reason` or `deny` outputs.
  - *The gh environment (with `agent-identity` on: Claude Code on every OS, and Codex where a codex app is pinned):* the install's `settings.json` `env`, and for Codex the `[shell_environment_policy.set]` table in `~/.codex/config.toml`, carries the app's identity into every shell the session starts. It is three speed bumps, with the hook's gh and git checks in front of them in Claude Code, and the identity parser in front of them in Codex, whose hook isn't recorded as seeing them.
    - *Placeholder login (`GH_CONFIG_DIR`):* the real `gh`, reached any way but the shim, the credential helper's owner fallback or the pin check's owner read (`ownerRead`, under *Recorded `gh`*), reads `~/.pact/gh-config/hosts.yml`, sends `pact-no-login` and gets a 401. Plain `gh auth token` and `gh auth git-credential` return the placeholder. It holds only while `GH_CONFIG_DIR` reaches the process that starts `gh`. When it doesn't hold:
      - *The owner fallback, by design:* on a repo no installation covers, the credential helper (`gitCredential`, then `ownerCredential`) runs `git credential fill` with `ownerEnv`, which drops `GH_CONFIG_DIR`. So any ordinary git call on such a repo, or a `git credential fill` naming one, even a made-up one, gets the owner's own credential. That credential is often account-wide: Git Credential Manager's stored login, or the owner's `gh` token where the helper is `gh auth git-credential` by full path. No row and no gh check stands in front of it, because the call holds no `gh` word; on a push, the parser checks the identity the push carries, not which credential the helper returns. While the fallback exists, the placeholder is no confidentiality control.
      - *A program that drops the key:* a script or program the session writes can remove `GH_CONFIG_DIR` from its own environment before it starts `gh.exe`, which then uses the owner's own config and keyring. The hook reads only the command text and its own environment, so this leaves no trace and no later call is refused.
      - *A writable folder:* the Write and Edit tools aren't hooked, and the hook checks that `hosts.yml` is the placeholder and the folder holds nothing else only before a call whose text holds `gh` as a word. So an editor tool, or any call without that word, can swap the folder, and a later `gh` started by a program whose command line lacks the word (a script, `cmd`, a runtime-built name) reaches the owner. The next call with the word is refused only if the folder is left changed; a program that puts it back leaves no trace.
      - *The keyring:* `gh auth token --user <owner login>`, and any program that reads the keyring or Credential Manager directly, reaches the owner's login. With the hook running, the `gh auth` rows read only a command whose program is `gh`, so a launcher they don't read (`cmd /c gh.exe …`, `bash -c`, `Start-Process`, a runtime's spawn) runs it and prints the token where the session reads it. No Claude Code deny rule names `gh auth` any more, so nothing stands in front of it while the hook can't start, times out, crashes or is turned off (`disableAllHooks`; whether a project's settings can turn off the owner's hooks is not measured), and auto mode's list of denied calls no longer names it either. A token printed into the transcript can reach a hand-off, a record or a post, and the poster's scan doesn't see it: it refuses only the values of its own environment's variables.
      - *Changes the hook doesn't compare (not measured):* `PATH` set at a higher settings scope or in a session environment file, or a launcher that rebuilds the environment (WMI, Task Scheduler, `runas`), can put the real `gh` ahead of the shim or hand a shell an environment without the keys. The hook compares only its own environment's gh and git keys.
    - *The shim first on `PATH`:* both shell tools find the shim for a plain `gh`, and the shim runs `gh-app.mjs gh`, which runs the recorded `gh` with a token narrowed to one repo: the one `-R`, `--repo` or `GH_REPO` names, which can be any repo an installation covers, or, for a read, the folder's `origin`. A read outside any clone, or on a repo no installation covers, gets the anchor's `metadata: read` token instead. `gh`'s local commands (`--version`, `--help`, `help`, `completion`, `extension list`, `alias list`, `config list`, `config get` not naming `oauth_token`, and `auth status` with no `-t`) run with no token, on the placeholder folder and the four token keys empty whatever the caller set; the shim refuses every other `auth`, `config`, `alias` and `extension` command, an allow-list that fails closed on a new subcommand. When it doesn't hold:
      - The shim folder holds only `gh`, `gh.ps1` and its marker, so `gh.exe` typed by name, `cmd /c gh`, and any program that starts `gh` without a shell (Node, Python, Go) reach the real `gh.exe`, where the placeholder is the only control.
      - An inline `PATH` prefix runs, so `PATH=<folder>:$PATH gh …` runs a `gh` the session wrote into that folder ahead of the shim, and that `gh` can drop the key (R14).
      - In Git Bash, `~/bin`, `/ucrt64/bin`, `/usr/local/bin`, `/usr/bin` and `/bin` come before the shim, so a `gh` placed there wins. `status` reports it (`gh shim first`).
      - `PATH` is a literal written at install, so a later change to the owner's `PATH` reaches sessions only after the next apply (`status` run outside a session: `PATH since install`; inside one it isn't checked).
      - Windows PowerShell 5.1 refuses `gh.ps1`.
      - A login shell's profile runs after the environment: macOS's `path_helper` and Debian's `/etc/profile` rebuild `PATH`, so a login shell (`bash -l`, `zsh -l`) can find the real `gh` first, where the placeholder is the only control, and a profile that exports a token key or `GH_CONFIG_DIR` overrides them (R14). A plain shell keeps them. Measured in CI: on the Ubuntu runner `bash -l` finds the shim; on the macOS runner `zsh -l` finds another `gh` first. Codex can start its shells as login shells, and Claude Code's shell tool sources a snapshot of the owner's login profile, which upstream reports say can replace `PATH`; neither is measured in a real session on macOS or Linux. The hook doesn't compare `PATH`, so where the shim isn't first, a plain `gh` finds the real one and the placeholder is the only control.
      - In Codex, other config layers can set the same keys after `~/.codex/config.toml`: a `-c` override at launch, a profile, or a trusted project's own Codex config. The install reads only the user file; the identity parser stays in front in Codex.
      - In Codex, the policy table's `PATH` is a literal written at install too, with the same gap.
    - *Empty token keys:* an inherited `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` or `GITHUB_ENTERPRISE_TOKEN` would win over the placeholder, so the install sets all four empty. The hook denies a candidate `gh` call when its own environment holds one of them that isn't empty, and when `GH_HOST` isn't empty; the install doesn't set `GH_HOST`, so that fails closed. `status` names a token key that isn't empty (`gh token in environment`), never `GH_HOST`. When it doesn't hold: the same launcher and environment-file routes as above.
    - *The hook's gh check:* before a call holding `gh` as a word (`identity-gh-env`), the hook denies when its own environment's `GH_CONFIG_DIR`, token keys, `GH_HOST` or `PACT_GH_PROVIDER` differ from what the install wrote, when the folder holds a file besides `hosts.yml`, or when `hosts.yml` isn't the placeholder. It reads state, never the call's text, and names keys, never a value. It doesn't hold for a call without the word, nor against an environment the hook doesn't share.
    - *The hook's git check:* before a call holding `git` as a word (`git.exe` too; `identity-git-env`), the hook denies when its own environment's `GIT_CONFIG_GLOBAL` is missing or isn't the pinned gitconfig, when `GIT_CONFIG_COUNT`, `GIT_CONFIG_PARAMETERS` or `GIT_CONFIG_SYSTEM` is set and not empty, or when the pinned gitconfig is missing, a link or not a file. It doesn't hold for a call without the word (a script, a runtime-built name), nor for a program that changes its own environment before it starts `git`: the hook reads only the command text and its own environment.
  - *Where those checks do not hold, for `gh-app.mjs`:*
    - `api()` checks only `NODE_TLS_REJECT_UNAUTHORIZED`, so a proxy holding a certificate authority Node trusts (`NODE_EXTRA_CA_CERTS`, `--use-system-ca`), reached through Node's proxy setting (`NODE_USE_ENV_PROXY`, `--use-env-proxy`), reads the app's JWT and tokens. The JWT mints a token for any installation, with every permission, until it expires (540 s). No guard refuses a call that sets `NODE_EXTRA_CA_CERTS`, so it can be set on a plain `gh` or `git push` call.
    - The real `gh` the shim starts inherits the proxy and certificate settings too (`HTTPS_PROXY`, the system store, and `SSL_CERT_FILE` off Windows), so the same proxy reads the scoped token it sends. The pin check's owner read (`ownerRead`) inherits them through `ownerEnv` as well, and there the token is the owner's. No guard refuses a call that sets `HTTPS_PROXY`.
    - The install's refresh runs with the owner's environment minus a deny-list, so the same route reaches the refresh.
    - git sends the credential helper's answer (an app token, or the owner's own credential on a repo no installation covers) under git's own TLS settings. The helper refuses only `GIT_SSL_NO_VERIFY` and `http.sslVerify` turned off through the environment, so `GIT_SSL_CAINFO`, `GIT_SSL_CAPATH`, a repo-local `http.sslVerify` or `http.sslCAInfo`, or a certificate authority in the store git's TLS reads lets a proxy read it. No new reach: a session can already ask the helper for the same answer.
    - These are Hardening notes, not built here; PACT-194 is the fix that comes next.
- **The pact's tools, for a password manager (`signet.mjs`, when `tools` names it).**
  - *Secrets by reference:* a session names a secret by a reference in the scheme of the provider's manager, the one whose token it holds (`pass://` for Proton Pass, `op://` for 1Password). A provider's manager is what its stored token says: setup writes it through signet, and a process running as the owner can write the store past the guard's speed bump (`Agents share your OS user`). signet sets each reference in the environment of the manager's run call (`pass-cli run` or `op run`), with no env file, and that call puts its value into one command's environment, masked in that command's output. Masking catches accidents only: a value encoded, sliced, written to a file or sent on gets past it.
  - *Where the token goes:* with Proton Pass, the agent token goes only into the login's environment, never an argument, after the pinned `pass-cli`'s path, name and SHA-256 are checked. With 1Password, the service-account token goes into the environment of every `op` call, never an argument, and the pinned `op`'s path, name and SHA-256 are checked before every `op` call that gets it. Setup refuses in a cloud session and without a terminal, prints the `pass-cli` it found before the token prompt, and passes over a `PATH` folder inside the working folder, unless that folder is home or a drive's root: run from there, the printed path is the check.
  - *Guard rules (a speed bump):* with signet on, the guard and Claude Code's deny rules stop a direct `pass-cli` or `op` call, either token's variable, signet's folders and store items, `signet.mjs setup` and the installed key store. In Claude Code the guard hook checks them too, by the program's base name in any letter case and past wrappers, and the deny rules stay as the fallback. Their text rows (the token's variable, the folders, store items, setup and key store) match only as written, so another letter case there goes around both. A quoted program name, a nested shell, an editor tool or an unguarded harness goes around them ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- **The pact's tools, for Linear (`linear-app.mjs`, when `tools` names it).** The tool connects each provider's harness to Linear as that provider's own Linear app; what it carries is the harness's business, not the tool's.
  - *Fixed endpoints:* the mint, the revoke and the bridge reach only fixed Linear URLs, follow no redirect, refuse to run with `NODE_TLS_REJECT_UNAUTHORIZED=0`, and never print a token, client id or secret but in `header`'s one line, which checks the server URL and name it is asked for.
  - *Where those checks do not hold:* a trusted project's helper command that sets the checked variables inline, and a proxy or extra certificate authority in the environment (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`), which reads the client secret and the tokens, as for `gh-app.mjs` above. A Hardening note, not built here; PACT-194 covers `linear-app` too.
  - *No guard rules:* a session may run any of linear-app's modes. Who reaches Linear is controlled in Linear, where the owner removes an app or a user (d742).
  - *The app's identity and secret:* whoever holds a provider's Linear client secret mints tokens as that provider's Linear app, reaching every public team, until the owner rotates the secret in Linear. A minted token stays good for up to 30 days, or until the secret is rotated. Recovery for a leaked token or secret: rotate the client secret in Linear, save the new one in your password manager, and run `mint` for that provider ([linear-app](linear-app.md)).
  - *linear-app's tokens at rest:* each provider's Linear token is kept as signet's token is, in the same stores, or after `setup --store file` on Linux in clear text in `~/.local/share/the-pact-linear-app/` and the owner's backups, and in a harness's own debug or MCP log if it logs the header helper's output. Against accidents only: any process running as the owner can read them.

**Residual classes:** `Posts are public`, `Who counts as you`, and `Text steers a session` (for what a steered session sends).

- **Rules this boundary rests on (each a control):** Read every commit before a push, and every post before it is sent, for a secret or a personal detail.

- **Also accepted under `Posts are public`:**
  - *Lenses, builder files, and cloud/remote messages:* a lens can send a secret out through a post, a builder file keeps what was typed into it, and a message to a cloud or Remote Control session leaves the machine when a session sends it.
  - *`coverage`'s `jev` backend (resting on TypeSafe's place under `Scope`):* what the scan does not read reaches TypeSafe, an encoded secret and an open hole's detail included. A clone whose `origin` names a listed repo is sent as that repo, and so is a finding passed with another listed repo's folder. `TYPESAFE_API_KEY` sits in the environment of every session where it is set, and a steered session sending it or calling TypeSafe with it fits `Text steers a session`. While zero data retention is not confirmed in writing, a send through `jev` fits no accepted class and comes to the owner.

- **Also accepted under `Text steers a session`:**
  - *signet's reach:* once signet is on, a steered session can put any secret the grants of every provider you set up reach, custom ones included, across the managers they use, into a command it writes, and send it anywhere. The session folder is a live credential for about two hours that any process running as the owner can use, past signet's use log. A session that preloads code into signet's own node, or points the key store's helpers at a planted program through their environment (`SYSTEMROOT`, a loader or bus variable), can take an agent token itself, usable off the machine until it expires, past the log. `pass-cli run` keeps the caller's home variables, so a config file `pass-cli` reads there, if it reads one, steers the call that holds the live session. A session that swaps the `pass-cli` program makes the next `run` refuse `pass-cli/changed`; if the owner then runs setup again without reinstalling `pass-cli`, setup pins the swapped program and hands it the token. The refusal and the guide say to reinstall it first unless the owner upgraded it. Another `pass-cli` put earlier on `PATH` makes no refusal: the next setup finds it, and the path setup prints is the only check ([signet](signet.md)).
  - *1Password's token in the environment (a stated residual, accepted by the owner with an expiry on each service account, for every provider set up with 1Password, custom ones included):* for each provider set up with 1Password, its service-account token sits in the environment of every `op` call signet makes, and in the starting environment of signet's shim for as long as an `op run` command runs. The command a session runs through signet can read it from its parent in one line and print it unmasked, and so can any other process running as the owner. The shim keeps it only out of the command's own environment, against accidents. signet keeps the caller's `NODE_OPTIONS` off the shim, so a debugger port or a diagnostic report doesn't carry the token past the owner's processes. A token used off the machine reads every item the service account can see, until the owner revokes it or it expires. Nothing on the machine records that use; 1Password's own record, if the plan keeps one, is the only trail. With Proton Pass the token lives only in the login call, and the open session folder is the live credential instead, for about two hours.

- **Also accepted under `Who counts as you`:**
  - *Foreign tokens and commit emails:* a foreign token or a commit's email can read as the owner or as the owner's agent app.
  - *Unpinned providers and exempt `gh`/`git` commands:* any provider unpinned in `github.json` at runtime (`codex` or `antigravity` absent from `apps`) passes through silently and writes with the owner's own Git and `gh` credentials. `git pull` is excluded from guarded `git` write subcommands (`git push` stays guarded). The rest splits by setup:
    - *With the gh environment installed (Claude Code, and Codex where a codex app is pinned):* a plain `gh` write goes through the shim. On a repo the app is installed on it runs as the app; elsewhere it is refused. `gh run` and `gh workflow` writes run as the app, with a token the shim mints with `actions: write`.
    - *Without it (Codex, Antigravity, macOS, Linux, Claude Code cloud):* a plain `gh` write to another owner's repo passes and runs under the owner's `gh` login (a repo the app is installed on included). Exempt `gh run` and `gh workflow` writes run under the owner's `gh` login.
  - *User gitconfig includes and speed-bump gaps:* each provider's gitconfig includes `~/.gitconfig`, so your own `author.*`, `committer.*`, and signing settings still apply to commits ([agent identity](agent-identity.md#what-it-doesnt-stop)). A session can also still write as the owner via an unguarded custom harness, non-shell harness or MCP tools, and other speed-bump parser or harness-spawn/timeout gaps ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). Nested shell wrappers (`bash -c`, `pwsh -Command`, `cmd /c`, `Start-Process`) split by setup:
    - *In Claude Code,* a nested shell inherits the session's environment, so it carries the app for `git` (`GIT_CONFIG_GLOBAL`). With the gh environment, a nested `bash -c` or `pwsh -Command` carries the app for `gh` too, and a nested `cmd /c` finds the real `gh.exe`, which carries the placeholder.
    - *In Codex with a codex app pinned,* a nested shell inherits the policy's values the same way, so it carries the app for `git` and `gh` both.
    - *Elsewhere,* nested shells stay a gap: for Antigravity, and for Codex with no codex app pinned.
  - *Git config keys where the gh environment holds:* with no parser there, a bare `git -c` on a key the `identity-git-config` row doesn't name runs: the hooks, `core.fsmonitor`, filter, diff, merge-driver, `gpg` and `protocol.*.allow` keys run a program, which a session can already do ([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)), and git's child holds no token; `user.*`, `author.*` and `committer.*` set author fields, accepted under *Foreign tokens and commit emails*. `gh-app.mjs git` keeps its own list but for `core.editor` and `sequence.editor`, which only pick the program git opens for a message, so agents set them to `true` to skip it (PACT-254 S12).
  - *The keyring:* `gh auth token --user <owner login>` reads the owner's keyring entry. The `gh auth` rows refuse it where a shell runs it as a command. A command inside another shell's string (`bash -c "gh auth token"`), another spelling of the subcommand, or a program that reads the keyring or Credential Manager directly, reaches the owner's login. Claude Code's `gh auth` and `--config-env` deny rules are gone, since a `*` pattern only matches text and refused mentions (PACT-258): with the hook down (it can't start, times out or crashes), the real `gh` run by its full path with `--user <owner login>`, past the shim, reads the keyring. Plain `gh auth token` still meets the shim's refusal and the placeholder.
  - *The gh environment's residuals:* the gh environment narrows this class against ordinary command shapes in Claude Code and Codex on every OS ([ADR 0192](adr/0192-a-sessions-identity-comes-from-its-environment.md), [ADR 0197](adr/0197-the-gh-environment-holds-on-every-cell.md)), and leaves these routes:
    - R1: a call that changes the gh config folder and puts it back in the same call; the hook reads the folder's state, not the call's text, so it refuses only a folder left changed, at the next call holding the word `gh`;
    - R2: moving the gh config folder aside in one call, which rests on gh's keyring fallback, unmeasured;
    - R3: a renamed copy of `gh.exe`, since every structural deny needs the word `gh`;
    - R10: in the caller's folder, `gh`'s `git` children honour that repo's hooks, `core.fsmonitor` and `core.sshCommand` with `GH_TOKEN` set (`gh` finds `git` through `safeexec`); no new reach;
    - R11: the credential helper's owner fallback (see *The owner fallback, by design*, under *Placeholder login*), a designed route, not a spelling gap: an ordinary git call on a repo no installation covers gets the owner's own credential (PACT-193);
    - R12: the `CLAUDECODE` mark, which the install reads to keep the recorded `PATH`, can be spoofed; the owner's word on the apply stands in front of it;
    - R14: a command that changes its own environment, in every harness: `env -u GH_CONFIG_DIR gh …`, `GH_CONFIG_DIR=<other> gh …`, `GIT_CONFIG_GLOBAL=<other> git push`, `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=credential.helper … git push`, `PATH=<folder>:$PATH gh …`, a clear of the whole environment, or a program or script that drops `GH_CONFIG_DIR` before it starts `gh`, reaches the owner's login and credential. So does a shell profile that exports a token key or `GH_CONFIG_DIR`. A token value written inline (`GH_TOKEN=<value> gh …`) also stays in the transcript and the shell's history. The env rows that refused the inline shapes were deleted (PACT-258): they were speed bumps a script gets past, and in the guard audit they refused 53 calls, every one a mention (a pattern, a string, a fixture), never a change. The owner took usability ("they should be removed completely. It's pretty hard to tune something like that"). Against such a command, the placeholder and the hook's state checks catch accidents only.

    None is new reach: before the gh environment, a plain `gh` and the fallback both reached the owner's login. A steered session's reach to the owner's login is unchanged while the owner fallback stands. The routes that close R1 to R3 and R11 are PACT-193's work; R14 is the owner's trade.
  - *Gitconfig and remote escapes:* a global git write that rewrites the agent gitconfig (the next dry run refuses a rewritten pact line, or a credential, url, http, or include section or bare key below the marker, in the Claude gitconfig as a line-based check reads them; other lines below it are the owner's and pass), an SSH remote or `url.*.insteadOf` rewrite, an askpass program, a helper in a repository's own config, or a remote URL that carries credentials or an `http.*.extraHeader` with an auth header. Rules alone hold those, and `status --provider <provider>` reports each git-helper escape it can see.
  - *App private key reach and workflow Secrets:* whoever holds an app's key can mint for every installation, with every permission, until the key is deleted on GitHub, and can open PRs that local sessions run and a session may merge on a checkpoint. An app token's holder (a steered session included) can run a workflow with any installed repo's Actions secrets; if the owner's own credential lacks the `workflow` scope, that is new reach and goes to the owner before the switch stays on.
  - *Key at rest and leak recovery:* the key at rest belongs to the machine: in Credential Manager on Windows, the Keychain on macOS, a Secret Service on Linux and WSL, or, after `setup --store file`, in clear text in `~/.local/share/the-pact-gh-app/` and the owner's backups. Every store lets a program running as the owner read it without a prompt. Setup refuses where `CLAUDE_CODE_REMOTE` is set (Claude Code's cloud sessions), against accidents only: a session can clear it, and another cloud or remote Linux sandbox sets none, so a key set up there sits off the machine, and no refusal stops a `.pem` copied there ([agent identity](agent-identity.md#where-the-key-is-kept)); the owner accepted that residual (PACT-37). A steered session sending it out fits `Text steers a session` and `Posts are public`, and a DER key leaked as base64 escapes PEM scanners. Because a personal account keeps no record of a key's use, any leak is answered by the [leaked-key order](agent-identity.md#a-leaked-key), which uninstalls the app first to cut every live token.
  - *signet's tokens at rest:* each provider's agent token is kept as gh-app's key is, in the same stores, or after `setup --store file` in clear text in `~/.local/share/the-pact-signet/`; each session folder's key is in the OS keyring, kept by `pass-cli`. With 1Password, each provider's service-account token is kept the same way, under a store item of its own. Against accidents only: any process running as the owner can read them, rewrite `uses.jsonl`, and rewrite the pin in the store along with `pass-cli.json` or `op.json`. A leaked token is answered by revoking or renewing the agent in Proton Pass first, or by revoking the service account in 1Password first ([signet](signet.md#a-leaked-token)).

## Scope

**In scope:** the four boundaries above. A session steered by outside text stays in scope though it runs as the owner.

- **Out of scope:**
  - **The machine (excluded).** The owner's own computer, or a sandbox run on it, with every program, process, account, file, and memory made there, is excluded under Scope; a local tool's data on a user's own computer is that user's machine. A cloud session's sandbox, a service a project deploys, and that service's users' devices are not the machine (they stay in scope).
  - **Local state and trusted programs (no finding).** What starts and ends on the machine is no finding: other local accounts, unencrypted copies (the install's backups, kept-local reports, hand-off notes), a program already running as the owner that nothing in scope started, supplied, or steered, and loss of work with no attacker. The programs, processes, and agents the owner starts there, sessions and lenses included, are trusted: the pact guards against their mistakes, not their turning hostile, unless outside text steered them, which stays in scope; a check against a mistake needn't hold against an attacker.
  - **Cloud sandbox copies (excluded).** In a cloud session, unencrypted local copies (the install's backups, kept-local reports, hand-off notes) sit in Anthropic's sandbox and are excluded under Scope, though code that reached the sandbox from outside stays in scope.
  - **Machine host controls on derived outside input.** What the machine makes from outside input stays outside input (in scope). The machine's antivirus, account isolation, and disk encryption hold it at the host level.
  - **Edits and external providers (excluded).** Excluded under Scope: the owner's own edits and account edits in the browser; Claude Code with Anthropic's models and servers, Codex with OpenAI's, Antigravity with Google's, and GitHub; TypeSafe, as a provider the user chose, like Anthropic, while zero data retention is confirmed in writing; Linear, as the owner's issue tracker, which receives each provider's Linear app credentials at each `linear-app` mint and its token on every connector call; Proton Pass, when the owner sets up a provider with it, which receives each signet use's reason and references (its agent monitor records each `run` as an `ItemRead` with the reason, C12) and the agent identities in the owner's own account by design (`pass-cli`'s telemetry is not documented); 1Password, when the owner sets up a provider with it, which receives each provider's service-account token on every call, the items each `run` reads, and the device and client details `op` sends, but no reason, since signet sends it none (whether it keeps a record of the service account's use on every plan is unverified, and C11 records it; `op`'s telemetry is not documented); and the provider of a synced or backed-up copy, though [install.md](install.md)'s rule to never sync, share, or commit the backups folders still holds. While zero data retention is not confirmed in writing, a send through `jev` fits no accepted class and comes to the owner.

**Root of trust:** the owner's GitHub account and the owner's private issue tracker account (whoever controls either counts as the owner, and so do whoever and whatever the owner admits to that tracker), plus each pinned agent app's private key for code (its holder's PRs count as insiders' code, and recovering the owner's account does not revoke it).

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
- **A session takes checkpoints alone.** A session takes each checkpoint, a call the rules keep for the owner, as its own logged pick, open security picks included, on words from any prompt or replies it can't tell from its starter's, and nothing waits except the cleaner's override rule, an install apply, and `mise trust`.
- **What you install and CI run.** Plugins and skills, this repo's publisher, bootstrap and release job's token, a trusted mise config, a program a clone supplies by bare name, the pinned llama.cpp build, a decision model of one of two pinned variants, the type checker's pinned npm packages, the `gate` job's unpinned Secret Service packages, and the gate's unscanned test files run with the owner's rights or a write token.
- **Pinned design-system code.** The owner's design system is inlined into Scriptorium at a pinned commit and runs with the page's powers, a folder the owner grants included, and a re-pin is reviewed like any change, with no security pair of its own.
- **The pact gets loosened.** A steered session can leave a foothold that later sessions or installs load, or install a commit unprompted, and a configuration, a project's lists or a builder file can rewrite the security defaults or add agents.
- **Review rests on rules.** No test runs a lens, the gate's tests are ordinary code, and work that publishes or handles credentials can run below the thorough tier.
- **Posts are public.** Reports, step logs, fix work for a reported hole and a session's own posts stay public, except on the owner's private issue tracker (`docs/agents/issue-tracker.md`), and can carry a secret, a personal detail, a revealing path, hidden characters, or a secret or hidden character in a page-only form the poster's copies don't read.
- **Who counts as you.** Every session posts as the owner, or as a pinned agent app and can still write as the owner by the routes above, while an app's key holder counts as the owner for code, and a session holding the owner's git or `gh` credentials can make a stable tag directly on GitHub. A lead can move work through its sessions, the record doesn't show who made a call, the poster's edit checks catch accidents only, and the author checker trusts a clone's `origin` by its path. The owner's own credentials a session can read, and how an agent identity is treated, are under `Agents share your OS user`.
- **Agents share your OS user.** Every session and agent runs as the owner's own OS user, so it can read what the owner can on disk: the owner's own `gh` login, git credentials, SSH keys and browser cookies, besides signet's and the apps' tokens (`Key at rest`). The agent identities (the GitHub app, Linear app and password-manager accounts each provider acts as) narrow what a session posts and acts as; they don't narrow what it can read. The owner treats an agent identity as a person's identity, on zero trust and least privilege: each identity gets the least grant it needs, an expiry where the provider offers one, and an off-machine record to notice misuse, and a leak is answered by revoking it. A session steered into misusing one (`Text steers a session`) is defended against as a person is against phishing and other social engineering: pretexting, impersonation, a planted link or file, an urgent request from a source that seems trusted. Running the agents under a second OS user that holds only the agent accounts, with no access to the owner's, adds a boundary at the OS user; that is the person's choice, never a pact default, and the pact adds no guard, check or install step for it.

## Open gaps

- No setting yet for trusted accounts on a team repo.
- The poster's edit checks read the source text, not GitHub's rendered page.
- `~/.pact` is outside Claude Code's protected paths, and no ask rule covers it.
- Not yet the owner's: the type checker's packages, as a widening of `What you install and CI run` (PACT-153, [ADR 0184](adr/0184-the-type-check-holds-todays-complaints-as-a-baseline.md)).
- Not yet the owner's: PACT-105's other class widenings and placements; treat each as open ([ADR 0173](adr/0173-the-threat-model-takes-codex-and-antigravity.md)).
