# The agent identity switch

`agent-identity` in `~/.pact/config.json` is `true` or `false`, `false`
when unset; the builder's Settings dialog shows it. A project configuration may
not set it, and no preset or builder file turns it on. While it is on, the
renderer adds a `Use your pinned GitHub App` rule into Claude Code's `CLAUDE.md`
and Codex's and Antigravity's `AGENTS.md`, telling sessions that plain `gh`
returning 401 is expected and naming the three routes (`gh-app.mjs gh` for
GitHub reads and PR work, the app's credential helper for git, and `poster.mjs`
for posts). While it is
on, the pact guards git and `gh`
writes across local sessions in Claude Code, Codex and Antigravity so
git writes to GitHub, and `gh` writes on your own repos, run as the GitHub
App you create under your own account (see
[the helper](reference.md#pact-tools)). The app's name is yours to choose: the
examples use "Mephisto's Homunculus" for Claude Code, "Mephisto's Wagner" for
Codex and "Mephisto's Euphorion" for Antigravity, and nothing in the pact names
them.

<!-- toc -->

- [Setting it up](#setting-it-up)
- [Where the key is kept](#where-the-key-is-kept)
- [What it does](#what-it-does)
- [What it doesn't stop](#what-it-doesnt-stop)
- [What the install checks](#what-the-install-checks)
- [Turning it off](#turning-it-off)
- [Rolling back](#rolling-back)
- [Retiring an app](#retiring-an-app)
- [A leaked key](#a-leaked-key)

<!-- /toc -->

## Setting it up

The switch needs each provider's app pinned in `~/.pact/github.json` and its
gitconfig, `~/.pact/gh-app-<provider>.gitconfig`, which `gh-app.mjs setup`
writes per provider (`claude`, `codex` or `antigravity`). The install checks
`claude`'s pin and gitconfig before writing; Codex and Antigravity skip
install-time pin checks and enforce at hook runtime whenever that provider is
pinned. The helper isn't installed until the switch is on, so run setup from the
clone (`node pact/tools/gh-app.mjs setup --provider <provider> --app-id <n> --key <downloaded .pem>`),
under the Node the install will run under (an absolute path to a program called
`node`, not a shim; run `node ~/.pact/tools/gh-app.mjs refresh --provider <provider>`
after moving or upgrading Node). Without `claude`'s pin and gitconfig, an
install into Claude Code refuses: run setup.

## Where the key is kept

The key store that keeps it, `keystore.mjs`, is shared with two opt-in tools: [signet](signet.md), which keeps each provider's password manager token the same way, and [linear-app](linear-app.md), which keeps each provider's Linear token. Each tool's items are under its own name (`the-pact/gh-app/`, `the-pact/signet/`, `the-pact/linear-app/`), and none reads another's. [ADR 0204](adr/0204-secrets-live-in-the-platforms-store.md) has the reasons.

Setup keeps the app's private key, and the tokens it mints for up to an hour,
in the platform's secret store. `status` names it on its `store:` line. When the
store is locked or fails, `status` prints `key: absent` with
`store: <kind> (not answering)`: the key may still be there.

| Platform | Store | What it needs |
| --- | --- | --- |
| Windows | Credential Manager | nothing more |
| macOS | your default keychain, the login keychain on most Macs | an unlocked keychain: over SSH, run `security unlock-keychain` first |
| Linux and WSL | a Secret Service, such as gnome-keyring | `/usr/bin/secret-tool` (on Debian and Ubuntu, the `libsecret-tools` package) and a running, unlocked Secret Service on your session bus |
| Linux and WSL, by choice | the key folder, `~/.local/share/the-pact-gh-app/` | `setup --store file` |

- **No Secret Service answers** on most WSL installs and headless boxes. There,
  setup refuses with "no secret store answers here" before it calls GitHub.
  Start one, such as gnome-keyring, or run setup with `--store file`.
- **The key folder** holds the key and the tokens in clear text, each file
  readable by you alone, so any program running as you can read them, and so
  can your backups. It sits outside `~/.pact`, which sessions read, so
  sessions have no reason to read it, though nothing stops one that does.
  `HOME` places it: use `--store file` only where your home is on a local
  disk, not a network or synced folder or a Windows drive under `/mnt/`, and
  never with `HOME` inside a repository. While it exists every mode uses it,
  and setup without `--store file` refuses.
- **Moving between stores:** run `forget` for each provider (it removes the key
  folder once it is empty), then `setup`, with or without `--store file`.
  Setup never copies a key from one store to another, so a move takes a new
  key from the app's page. A move to the key folder without `forget` first
  leaves the old key in the Secret Service, where status and `forget` no
  longer see it; remove it by hand as below.
- **A Claude Code cloud session keeps no key:** setup refuses where
  `CLAUDE_CODE_REMOTE` is set, since a cloud sandbox is off your machine. That
  check is against accidents only: a session can clear the variable, and
  another cloud or remote Linux box, such as a Codex cloud task or a
  Codespace, sets none. Run setup only on your own machine.
- **Every store lets a program running as you read the key without a
  prompt,** as Credential Manager always has.
- **To remove the entries by hand,** when `forget` can't reach the store, take
  every item named `the-pact/gh-app/<provider>/…`:
  - Windows: Credential Manager, under Windows Credentials, Generic Credentials.
  - macOS: `security delete-generic-password -a the-pact -s the-pact/gh-app/<provider>/key`,
    and the same for each `…/token/…` item Keychain Access lists.
  - Linux with a Secret Service: `secret-tool clear pact-store the-pact`
    removes every item the helper made, for every provider.
  - The key folder: delete `~/.local/share/the-pact-gh-app/`, which holds every
    provider's key.

## What it does

- **The tool.** The renderer adds `gh-app` to the `TOOLS` line (the `tools` list
  still refuses it), so the install copies `~/.pact/tools/gh-app.mjs`,
  with its own WARN in the dry run.
- **Two `env` keys in Claude Code's `settings.json`.** `GIT_CONFIG_GLOBAL`,
  pointing at `gh-app-claude.gitconfig`, and `GIT_TERMINAL_PROMPT` as `0`. The
  install records them in the `entries` of `install.json`. The gitconfig
  includes your own global git config, sets the bot as `user.name` and
  `user.email` (your own `author.*` settings still win; see below), and drops
  Git Credential Manager, so a failed mint fails an HTTPS push, except on a
  repo the app isn't installed on (below).
- **The app wherever it is installed.** The helper mints a token for any repo
  an installation of your app covers, whoever owns it, and finds that
  installation through GitHub's API. Where none covers the repo, git falls back
  to you: `git-credential` answers with your own credential, from
  `git credential fill` under your normal git config (with
  `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`), and says so. "Not
  installed" is remembered for ten minutes, and a remembered miss is not
  checked against the pin again in that time. The bot stays the commit author
  either way. Any other refusal, a failed pin check included, never falls back.
  `gh` mode and the poster don't fall back: on a repo the app isn't installed
  on, they refuse, but for a read through the shim (below). Other accounts can install the app only when you make it
  public on GitHub.
- **The recorded `gh`.** Setup and refresh find the real `gh` on `PATH` and
  record it in `~/.pact/gh-path.json`, printing its path. The search takes
  `gh.exe` only on Windows (never a `.cmd`, `.bat` or `.ps1`) and skips empty
  and relative entries, folders inside the working folder and any folder
  holding a `gh` shim's marker, `.pact-gh-shim`. `gh` mode and your own reads
  (the pin check, setup's read of your login) run only that file, so a shim
  named `gh` never answers them; your own reads run without `GH_CONFIG_DIR`
  or any `PACT_GH_*` variable. With no usable record (none yet, or `gh` moved
  or upgraded), they refuse: run
  `node ~/.pact/tools/gh-app.mjs refresh --provider <provider>`.
- **What a `gh` token can do.** Your settings on each app decide. A `gh`
  write, or any call through the `-R` entry, gets a token holding every
  permission the app's installation holds, at the level it holds it, on one
  repo. A read gets each of those at read, less `workflows` and `profile`,
  which GitHub grants only at write. So a permission you grant and accept,
  such as code scanning alerts, reaches `gh` with no change to the pact.
  - **The never list, never asked for:** `administration`, `repository_hooks`, `environments`,
    `secrets`, `dependabot_secrets`, `codespaces_secrets`,
    `repository_advisories`, `secret_scanning_alerts`, `actions_variables`,
    `members`, `team_discussions`, `custom_properties_for_organizations`,
    and any key starting `organization_` or `enterprise_`. Granting one to an
    agent app has no effect on sessions; it stays yours through your own
    login. A session steered by text it read could otherwise use one to turn
    off the `main` or tag rulesets, add a deploy key, collaborator or webhook
    that outlives the token, change deployment protection rules, write
    secrets, publish a private advisory, read leaked secret values or Actions
    variable values, or reach past the one repo.
  - **Read at most:** `checks` and `statuses`. At write a session could post
    a passing check or status that `main`'s required checks would take.
  - **New permissions reach sessions.** The never list names what is left out, so a
    permission GitHub adds later reaches sessions once you grant it, until
    the list names it.
  - **Every pinned app.** `--provider` picks any pinned app, so a session can
    reach the widest of your apps' grants, less the list.
  - **After a change.** After adding or removing a permission on an app, run
    `node ~/.pact/tools/gh-app.mjs refresh --provider <provider>` for each
    provider whose app changed. Refresh revokes and deletes that provider's
    cached tokens, so the change holds at once rather than within the hour;
    it also ends the current token of any other session using one, whose next
    call mints anew. A revoke GitHub doesn't confirm (offline, say) is said
    in one line, and that token lives at most an hour.
- **`gh` mode's two entries.** `gh-app.mjs gh --provider <provider> -R <owner>/<repo> -- <gh args>`
  runs `gh` as the app, with the token above. `--shim` in place
  of `-R` is the entry a `gh` shim calls (the gh environment, below): the repo
  comes from `-R` or `--repo`
  in the `gh` arguments, then `GH_REPO`, then, for a read only, the folder's
  `origin`, read from `.git` as plain text (a `github.com` URL only, and never
  through an `include` or an `insteadOf`). A read gets a read-only token; a
  write needs `-R`, `--repo` or `GH_REPO`. `gh`'s local commands
  (`--version`, `--help`, `help`, `completion`, `extension list`,
  `alias list`, `config list`, `config get` not naming `oauth_token`, and
  `auth status` with no `-t`) run through the shim with no token, on the
  placeholder login and the four token keys empty, whatever the caller set;
  every other `auth`, `config`, `alias` or `extension` command is refused
  (`gh/local`). With `-R`, those four groups are refused whole. A read that names no repo, run in
  a folder with no `.git` above it, takes the `metadata: read` token below and
  runs with no `GH_REPO`; a clone whose `origin` can't be read is still
  refused. On a repo the app isn't installed
  on, a read through the shim runs as the app with a `metadata: read` token
  narrowed to one repo of your installation, so it sees what the app sees
  there; a write there is refused. That one repo is found once, by a
  short-lived installation-wide `metadata: read` token revoked straight after.
  It is a public repo of your installation when one is among the first hundred
  listed at that first use; otherwise it is a private one, whose name and
  metadata a session can then read, and it stays the anchor if it is made
  private later. Its name is
  kept with the cached tokens until `forget`. Either way `gh` runs in your folder
  with `GH_REPO` set to that repo, and a `gh` it starts that comes back to
  `gh-app.mjs gh` is refused.
- **CI watches poll once a minute at most.** In both entries, `gh run watch`
  and `gh pr checks --watch` are refused before any token is minted
  when `--interval` (or `-i`) is missing, under 60 or not a whole number: the
  app's hourly REST quota is shared by every session on it, and gh's default
  watch polls every few seconds. Wait for the Brigade pane's PR note, or rerun
  with `--interval 60` or more.
- **A count of `gh` runs.** Each `gh` run that gets as far as starting `gh`
  adds one to `~/.pact/gh-app-calls.json`, under its UTC hour and
  `<provider>/<session>`, so an overrun of the quota shows which sessions made
  the calls. The session is `CLAUDE_CODE_SESSION_ID` for Claude Code; Codex,
  Antigravity and a missing or odd id count as `unknown`. It keeps 48 hours,
  holds no call text, token or output, and counts runs, not the REST calls
  one run makes. A count that can't be read or written is skipped, never a
  reason to stop the call, and two sessions writing at once can lose one.
- **The gh environment (Claude Code, Codex and Antigravity, every OS).** A session's plain
  `gh` runs as the app. With the switch on, it installs for Claude Code,
  Codex and Antigravity wherever they are taken, on Windows, macOS and Linux, except Claude
  Code cloud (`CLAUDE_CODE_REMOTE` set) and a Codex or Antigravity with no app pinned for that provider;
  for each of those the dry run says `gh environment: not installed for
  <harness> (<why>)`. Antigravity has no settings field for shell environment variables, so its PreToolUse hook (`antigravity.mjs`) injects all nine identity keys (`GIT_CONFIG_GLOBAL`, `GIT_TERMINAL_PROMPT=0`, and the seven `gh` keys) per `run_command` invoking `gh` or `git` via `overwrite` with `decision: "allow"` (preserving Antigravity's permission checks across `;`-separated segments, never emitting `auto_approve`, and upgrading to `force_ask` when a table `ask` rule also matches).
  - **Files.** `~/.pact/gh-config/hosts.yml`, a placeholder login
    (`pact-no-login`), so the real `gh`, reached any way but the shim, the
    credential helper's owner fallback or the pin check's own read, sends
    the placeholder and gets a 401; and in `~/.pact/gh-shim/` the shim `gh`
    (Git Bash), `gh.ps1` (PowerShell 7) and the marker `.pact-gh-shim`. Both
    shims run `gh-app.mjs gh --shim` with the install's own Node, named by its
    full path, and `gh.ps1` refuses under Windows PowerShell 5.1 with
    `run gh from pwsh 7, or use gh-app.mjs gh`. Outside Windows the shim `gh`
    is written mode 0755, so a `PATH` lookup finds it. Claude Code's guard
    launcher on Windows, `claude.cmd`, names the same Node.
  - **Seven more `env` keys.** In Claude Code's `settings.json` `env`, and
    for Codex in `~/.codex/config.toml`'s `[shell_environment_policy.set]`
    table beside its own `GIT_CONFIG_GLOBAL` (`gh-app-codex.gitconfig`) and
    `GIT_TERMINAL_PROMPT`, as [Codex's shell environment
    policy](install.md#codexs-shell-environment-policy) says, with a root
    `allow_login_shell = false` so Codex's shells run no login profile after
    them:
    `GH_CONFIG_DIR` (the pact's gh config folder),
    `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` and
    `GITHUB_ENTERPRISE_TOKEN` (empty), `PACT_GH_PROVIDER` (the harness) and
    `PATH`: the shim folder, then the install's own `PATH`, less empty and
    relative entries and folders inside the working folder. The dry run never
    prints `GH_CONFIG_DIR`'s or `PATH`'s value. Run from inside a Claude Code
    session, the install keeps the `PATH` it recorded (`PATH: kept as installed`),
    or, with none recorded, skips the gh environment with a WARN; run it from
    your own terminal. A `PATH` that changed since is said
    (`PATH: changed since install`) and rewritten by the apply.
  - **Order and refresh.** The files are written before the keys, and the
    keys go before the files, so `GH_CONFIG_DIR` never names a missing folder.
    An apply that writes the gh environment runs
    `gh-app.mjs refresh --provider <harness>` itself, once for each harness
    whose gh environment it wrote, after its writes, so you don't run it by
    hand after that apply; Codex's refresh writes `gh-app-codex.gitconfig`.
    That refresh also clears each harness's cached tokens, as above; after an
    apply that writes no gh environment, run refresh yourself for each pinned
    provider, so cached tokens follow the installed `gh-app.mjs`. The install's bootstrap
    runs it with your own environment, less the gh token keys, `GH_HOST`,
    `GH_DEBUG`, `DEBUG`, `GH_CONFIG_DIR`, the `PACT_GH_` keys and
    `NODE_OPTIONS`, then sets `HOME` and `USERPROFILE` to the home the apply
    wrote to. It calls GitHub as you;
    if it fails, the apply exits 1 and says which refresh to run yourself. After an apply that changes the gh environment it says
    `restart open Claude Code sessions; they keep the environment they started with`,
    naming Codex too where its keys changed.
  - **The guard's rows.** With `agent-identity` on, `rules.json` holds rows
    that every harness's hook reads, with or without the gh environment. They
    refuse only what changes who `gh` or `git` acts as, or hands out a
    credential: `gh auth token`, `login`, `logout`, `switch`, `refresh`,
    `setup-git`, `git-credential` and `-t` after `gh auth` (in a cluster such
    as `-at` too, and inside `--show-token`); a `gh config` call naming
    `oauth_token`, which reads the keyring; `git --config-env`; and `git -c`
    or `git config` writes on `credential.`, `url.`, `http.`, `include`,
    `remote.`, `branch.`, `alias.`, `core.askpass` and `core.sshcommand`, a
    `gh-app.mjs git` call's git arguments included.
    - **A command, not text.** The `gh auth`, `oauth_token` and `--config-env` rows meet
      only a command whose program is `gh` (or `git`), past `&`, `call`,
      `.`, `env`, `time`, `timeout`, `mise` and `npx`. Where they can't read
      past one of those (`env -S`), and behind `sudo`, `nohup`, `exec`,
      `command`, `nice`, `xargs`, `iex` and the like, they
      read the whole command as text. Text the shell runs
      counts as a command: `"$(gh auth token)"`, a backtick, an `@" "@`
      here-string and a heredoc whose delimiter isn't quoted. Text it doesn't
      run doesn't: single quotes, an `@' '@` here-string, a heredoc with a
      quoted delimiter, a grep pattern, or a string handed to another
      program. A command inside another shell's string (`bash -c "gh auth
      token"`, `cmd /c`), under another launcher (`find -exec`, `Start-Process -ArgumentList`, a program's
      spawn), or in text handed to a shell or `eval` to run (a quoted
      heredoc or a pipe into `bash` or `pwsh`) isn't read. A redirection
      between `gh` and `auth` (`gh 2>$null auth token`) is read past.
      None of the rows is a Claude Code deny rule: a deny rule's `*` pattern
      can only match text.
    - **No env rows.** A command that sets, clears or unsets one of the
      keys above runs. The env rows that refused one went: they were speed
      bumps a script gets past, and they refused mentions far more often
      than changes. The keys still reach every shell, and against a command
      that changes them the placeholder and the hook's checks catch
      accidents only.
  - **Where the gh environment holds, the rows decide.** `rules.json`'s
    `ghEnv` names each harness whose gh environment the install wrote and
    whose hook gets the same environment as its shells, so the hook can check
    it on each call: today `{ "claude": true }` (an older install's `true`
    reads the same). Codex's hook isn't known to get its
    `shell_environment_policy` values, so Codex stays out of `ghEnv` and
    keeps the identity parser, while its shells still run `gh` through the
    shim. `ghEnvState` names it instead: before a Codex call holding `gh` or
    `git` as a word, the hook reads Codex's state, not its own environment.
    `~/.codex/config.toml`'s `[shell_environment_policy.set]` must still hold
    the values the install wrote, with no `include_only` or `filters` include
    dropping one, its root `allow_login_shell` must be `false`, the gh config
    folder must hold the placeholder alone, and the pinned gitconfig must be
    a file. Otherwise the hook refuses, naming the keys, and says to run the
    install's dry run and apply. For a harness in `ghEnv` the hook runs no
    identity parser: a plain `gh` call, a `gh`
    write included, runs as the app through the shim, and a chained `git`
    write runs with the app's gitconfig. Only the rows above, and the gh and
    git checks below, refuse; so in a session whose own environment lost
    the keys every `gh` and `git` call is still refused, and a record alone
    never turns the parser off. Those checks read the session's
    environment, never a change the call itself makes (`GH_CONFIG_DIR=…
    gh …` runs). `git -c` on a key the `identity-git-config` row doesn't
    name (`core.editor`, `user.name`) runs there too. The checks that
    live only in the parser don't run there: a `gh-app.mjs git` call
    naming another provider, or with Node flags before the script, isn't
    refused.
  - **The hook's gh check.** With the gh environment installed, the hook
    denies a call that holds `gh` as a word, each with a fixed reason that
    names the case and never a value, when:
    - its own environment lost a key the install wrote (`GH_CONFIG_DIR`
      elsewhere, a token key or `GH_HOST` set, or `PACT_GH_PROVIDER` other
      than the calling harness's), naming the key and saying to restart the session;
    - the gh config folder holds any file besides `hosts.yml`, or can't be
      read;
    - `hosts.yml` is not the placeholder the install wrote (missing,
      changed, or a link), saying to apply again.
  - **The hook's git check.** Beside the gh check, the hook denies a call
    that holds `git` as a word (`git.exe` too), with a fixed reason that
    names the key and never a value and says to restart the session or
    apply again, when its own environment's `GIT_CONFIG_GLOBAL` is missing
    or isn't the pinned gitconfig, when `GIT_CONFIG_COUNT`,
    `GIT_CONFIG_PARAMETERS` or `GIT_CONFIG_SYSTEM` is set, or when the
    pinned gitconfig is missing, a link or not a file. In a session opened
    before the install, even `git status` is refused until it restarts.
  - **`status`** adds `gh environment`, `gh token in environment` (key names
    only), `gh config folder`, `gh shim first` (naming each `PATH` folder
    ahead of the shim that holds a `gh`) and `PATH since install`.
- **Your own `git config --global` writes are kept.** In a session they land in
  the agent gitconfig. Setup and refresh keep every line below its last line,
  `# pact: the lines below are yours; setup and refresh keep them`. A
  `[credential]`, `[url]`, `[http]`, `[include]` or `[includeIf]` section below
  it makes setup and refresh refuse and the dry run say so, until you remove
  it; the dry run compares the rest of the lines above the marker only. A key
  git adds inside one of the pact's own sections (`[user]`,
  `[credential "https://github.com"]`) is the pact's, and refresh rewrites it.
- **Cross-harness identity guard (`~/.pact/guard/`).** Installs the shared guard
  (`guard.mjs`), `rules.json` (with `"identity": { "enabled": true, "posterOn": <boolean> }`, and `"ghEnv"` where the gh environment holds),
  and the per-harness wrappers even when `cleaner` is off:
  - **Claude Code (`claude.mjs`).** Merges a `PreToolUse` (`Bash|PowerShell|Agent`)
    hook into `~/.claude/settings.json` running `claude.mjs` through a hardened
    launcher (`~/.pact/guard/claude.cmd` via `cmd.exe /d /c call` with
    `NoDefaultCurrentDirectoryInExePath=1` and cleared `NODE_OPTIONS` on
    Windows; `/usr/bin/env -u NODE_OPTIONS node` on POSIX, naming the install's Node by full path, as the gh
    environment's `PATH` snapshot names it (a folder link resolved, a file link not), where that snapshot is written, so a later `PATH` change doesn't stop the hook; a version manager removing that Node does, until the next apply). Where the gh environment holds, the rows and the hook's
    checks alone answer (below). Elsewhere, Claude Code keeps
    `settings.json` `env` injection for normal `git` writes, and the hook
    denies plain `gh` writes on owner repos, account-scoped `gh` writes, and
    `git` override/unset attempts (`-c credential.*`/`user.*`, `unset`,
    `--config-env`, `GIT_CONFIG_COUNT`/`GIT_CONFIG_PARAMETERS`, etc.). The same
    hook refuses a [lens call that names a model](install.md#the-guard-across-harnesses).
  - **Antigravity (`antigravity.mjs`).** Intercepts plain `gh` writes, plain
    `git` writes missing `GIT_CONFIG_GLOBAL`, and `gh-app.mjs git` calls (unwrapping
    `gh-app.mjs git` for table rules and failing closed on Node flags, planted
    paths, mismatched providers, tainted `HOME`/`USERPROFILE`, or config/credential
    overrides). On eligible single simple `git` `run_command` calls, it emits
    `decision: "force_ask"` paired with `overwrite.CommandLine` routing through
    `gh-app.mjs git --provider antigravity -- <git args>` with the literal tool
    path (never `"allow"`). Where the home path holds a character other than a
    letter, digit, space or `_ . / : ( ) -`, such as an apostrophe, the rules and
    refusals use `"$HOME/.pact/tools/..."` and a plain `git` write is refused,
    not rewritten. The install never adds an allow rule to Antigravity's
    permission files: to stop the prompts, allow `gh-app.mjs` there yourself. The hook returns `deny` with `gh-app.mjs git` guidance on
    compound, wrapped, or overridden `git` commands and on `manage_task`
    (`send_input`) / `send_command_input`. When `antigravity` is pinned, the install writes the shared `gh-config`/`gh-shim` files and records `"ghEnvRewrite": { "antigravity": true }` in `rules.json`. On `run_command` calls that invoke `gh` or `git` (a `gh`/`git` segment, an unreadable or nested shell wrapper holding `gh`/`git`, or a shell substitution holding `gh`/`git`), after table `deny` rules and `antigravity-chained-tool` run, the hook verifies `GH_HOST` and `GIT_CONFIG_COUNT`/`GIT_CONFIG_PARAMETERS`/`GIT_CONFIG_SYSTEM` are empty/unset, `gh-config` is a regular non-symlink directory holding the intact placeholder `hosts.yml` alone, `gh-shim` is a regular non-symlink directory holding the shim files (with `~/.pact/gh-shim/gh` executable off Windows), `gh-app-antigravity.gitconfig` is a regular non-symlink file, `antigravity` is pinned, and the pact path is shell-safe, then rewrites `CommandLine` via `overwrite` to prepend all nine identity environment variables (`GIT_CONFIG_GLOBAL`, `GIT_TERMINAL_PROMPT='0'`, and the seven `gh` keys with `PACT_GH_PROVIDER='antigravity'`, overriding any inherited `claude` values) in PowerShell syntax on Windows or POSIX `export` syntax on macOS/Linux, emitting `decision: "allow"` (or `force_ask` when a table `ask` rule also matched, never `auto_approve`). When `ghEnvRewrite.antigravity` is inactive or on `manage_task` (`send_input`) and `send_command_input`, no rewrite is possible and the full identity parser (including `force_ask` -> `gh-app.mjs git` on simple `git` writes when `ghEnvRewrite` is off) stays on.
  - **`git` mode (`gh-app.mjs git --provider <provider> -- <git args>`).**
    Verifies the pin, the provider's regular non-symlink gitconfig, TLS settings,
    and closed option/override/credential/`git config` rules (`-c core.editor`
    and `-c sequence.editor`, which only pick the program git opens for a
    message, pass); resolves `git` on
    `PATH` via `realpath` (skipping `cwd`); starts from `cleanEnv` and strips
    `GIT_*` override, trace, execution, `SSH_ASKPASS`, `NODE_OPTIONS`, and
    fallback variables; sets `GIT_CONFIG_GLOBAL` and `GIT_TERMINAL_PROMPT=0`;
    and spawns `git` with `shell: false` and inherited stdio, returning its exit
    code. It refuses (`git/override`):
    - `--config-env`, `--exec-path`, or an option it doesn't know before the
      subcommand;
    - `credential` and `credential-*`, and a subcommand name that holds `/`, `\`
      or `.`;
    - a `git config` call that isn't a plain read;
    - `-c` on a `credential`, `user`, `author`, `committer`, `include`,
      `includeIf`, `http`, `url`, `remote`, `branch`, `alias`, `pager`, `gpg`,
      `filter`, `difftool` or `mergetool` key; on `core.askPass`, `sshCommand`,
      `fsmonitor`, `hooksPath`, `pager` or `gitProxy`; on `diff.external`, a diff
      driver's `textconv` or `command`, or a merge driver; and on
      `protocol.*.allow`.
  - **Codex (`codex.mjs`).** Denies plain `gh` writes and plain `git` writes
    missing `GIT_CONFIG_GLOBAL` with the exact `GIT_CONFIG_GLOBAL` +
    `GIT_TERMINAL_PROMPT=0` prefix to use.
  - **Environment already set.** Where the session's environment holds the
    provider's gitconfig, a `git` refusal names no prefix, whatever the
    harness: it says to run each `git` write as its own call.
- **Runtime pin, gitconfig, and repo-owner scoping.** At hook runtime, identity
  rules lazily read `~/.pact/github.json` only when a command holds a candidate
  `gh` or `git` segment (`env -S` or unknown `env` flag included). When
  `github.json` is absent or the provider has no entry in `pin.apps`, the
  provider passes through silently; a symlinked, oversized, or malformed
  `github.json` fails closed (`pin`). Before accepting or rewriting any
  repo-scoped `git` write, the guard checks that
  `~/.pact/gh-app-<provider>.gitconfig` exists as a regular non-symlink file,
  denying with `gh-app.mjs setup --provider <provider>` (or `refresh`) guidance
  otherwise. The guard finds a write's repo by inspecting explicit targets
  (`-R`/`--repo`, `GH_REPO`, `gh api` endpoint, `git push` target) and reading
  `.git/config` directly as plain text without spawning `git` (rejecting
  UNC/network paths and symlinks). A `git` write to any GitHub repo is guarded,
  whoever owns it, and the credential helper decides app or owner; other hosts
  pass through. The `git` writes it checks are `commit`, `push`, `merge`,
  `cherry-pick`, `revert`, `rebase`, `tag` and `am`, and, when the environment
  injects git config, every subcommand outside a fixed list of reads. `gh`
  writes are scoped to `pin.owner.login` repos: third-party
  and non-owner org repos pass through. Account-scoped `gh` writes and
  unreadable or unresolvable remotes fail closed (guarded). `gh run` and
  `gh workflow` writes and `git pull` are exempt. The identity parser runs
  beside the identity rows in every harness whose gh environment `ghEnv`
  doesn't record (Codex until its hook is measured, and Antigravity); where it
  records one, the rows and the hook's gh and git checks answer alone.
  [ADR 0202](adr/0202-the-identity-guard-reads-the-repo-itself-and-fails-closed.md)
  has the parser's reasons.
  - **When it can't tell which repo a write goes to, the write is guarded:** no
    folder or a relative one, an earlier `cd`, no `.git` above the folder,
    `--git-dir` or `GIT_DIR`, an include or `insteadOf` in the repo's config, a
    symlinked `.git`, and, in Antigravity, a workspace with more than one folder
    and no `Cwd`.
  - **`gh` reads are a closed list.** An unknown group, verb or flag counts as a
    write, so a new `gh` read command is refused until it joins the list in
    `guard.mjs`.
  - **An account-scoped `gh` write is refused whatever folder it runs in:**
    - everything under `gh auth` but a plain `status`;
    - every `gh stack` command but `view`;
    - `gh gist` writes, and any group the guard doesn't list, its reads
      included, such as `ssh-key`, `gpg-key`, `alias`, `config`, `extension` and
      `codespace`;
    - `gh secret` and `gh variable` writes with `--user` or `--org`;
    - `gh repo create` and `fork`, unless they name another owner, and every
      other `gh repo` write but `delete`, `archive`, `unarchive`, `edit`, `sync`
      and `set-default`, which are judged by the repo they name;
    - `gh project` writes without another owner's `--owner`;
    - a `gh api` write outside `repos/<owner>/<repo>`.
- **Session guidance.** Renders a one-line `Use your pinned GitHub App` rule
  into `AGENTS.md` for Codex (naming its gitconfig path and `gh-app.mjs` /
  `poster.mjs`) and Antigravity (naming literal tool paths for `gh-app.mjs git`,
  `gh-app.mjs gh`, and `poster.mjs`, with a dry-run warning that the rules hold
  the literal home path).
- **Left alone.** Your terminal.

## What it doesn't stop

Your own credentials stay reachable by these routes. `node ~/.pact/tools/gh-app.mjs status --provider <provider>`
(for `claude`, `codex` or `antigravity`) reports the askpass program, an SSH
remote, a URL rewrite and a helper set after the pact's; it does not report the
rest:

- An askpass program (`GIT_ASKPASS`, `core.askPass`, `SSH_ASKPASS`, often set by an
  editor's terminal) is tried after a failed mint, and `GIT_TERMINAL_PROMPT=0`
  doesn't stop it.
- An SSH remote, a repository-local helper, a credential-bearing URL, an
  `http.*.extraHeader` auth header, or an `insteadOf` rule. With an SSH remote,
  a commit is still the bot's, but the push goes out with your SSH key, since
  the gitconfig sets only the HTTPS helper. That is accepted: `status` reports
  `remote protocol: ssh`, and `git remote set-url origin https://github.com/<owner>/<repo>.git`
  moves the push to the app.
- A plain `gh` write to another owner's repo where the app is installed. With
  the gh environment (Claude Code, Codex, and Antigravity `run_command`), it goes through the shim and runs as the app. Without it
  (Claude Code cloud, or unpinned Codex/Antigravity, or scripts in Antigravity whose command line does not invoke `gh`), it goes out as your
  own login: `gh-app.mjs gh` runs it as the app, and nothing makes a session
  use it.
- A `git` write to a gist or another `*.github.com` host: the guard asks for the
  app's gitconfig, but its helper covers `github.com` only, so your own
  credential is used.
- Your own `author.*`, `committer.*` and signing settings, which the include loads.
- Your own git credential, for any repo the app isn't installed on, even one
  that doesn't exist: the helper can't tell git's call from a session's, so a
  session can read it. It is often account-wide (your `gh` token where your
  helper is `gh auth git-credential`).
- `GIT_CONFIG_GLOBAL` makes a session's `git config --global` write to the agent
  gitconfig, so a command that sets up git's helper swaps the pact's out. The guard refuses a
  missing or symlinked gitconfig, and the next dry run refuses a changed Claude
  gitconfig until you run `node ~/.pact/tools/gh-app.mjs refresh --provider <provider>`.
- Nested shell wrappers (`bash -c`, `pwsh -Command`, `cmd /c`, `Start-Process`).
  In Claude Code a nested shell inherits the session's environment, so it
  carries the app for `git`; with the gh environment, a nested `bash -c` or
  `pwsh -Command` carries it for `gh` too, and a nested `cmd /c` reaches the
  real `gh`, which holds the placeholder login. Elsewhere, for Codex and
  Antigravity, they stay a gap.
- `gh run` and `gh workflow` writes. With the gh environment they run as the
  app, with a token that holds whatever Actions permission the app's
  installation holds. Without it they are exempt
  and go out as your own login.
- `git pull` (excluded from guarded `git` write subcommands) and unpinned
  non-Claude providers.
- With the gh environment, these routes stay, as
  [the threat model](threat-model.md#what-leaves-the-machine) lists in full
  under `Who counts as you`:
  - a call that changes the gh config folder and puts it back, since the
    hook reads the folder, not the call's text;
  - moving the folder aside;
  - a renamed copy of `gh`;
  - another program reading the keyring or Credential Manager;
  - a `gh` ahead of the shim in Git Bash (`status` reports it);
  - the gh config folder is writable, and the Write and Edit tools reach it
    unchecked;
  - `gh` started by `cmd` or by a program, past the shim;
  - a program that drops the gh config setting before it starts `gh`;
  - a read from outside a clone uses the anchor repo's token, and the anchor
    may be a private repo.

  One check misfires, and fails closed: `gh config set` or
  `gh alias set` run by the real `gh` past the shim (the shim refuses both)
  writes a `config.yml` into the folder, after which every `gh`
  call is refused until that file is removed.
- A command that changes its own gh or git environment, in any harness:
  `GH_CONFIG_DIR=<other> gh …`, `env -u GH_CONFIG_DIR gh …`,
  `GIT_CONFIG_GLOBAL=<other> git push`, a `PATH` that puts another `gh` first,
  or a clear of the whole environment. It reaches your own login and
  credential; no guard row refuses it.
- `gh auth token` started by a launcher the `gh auth` rows don't read:
  another shell's string (`bash -c "gh auth token"`, `cmd /c gh.exe …`),
  `Start-Process`, or a program's spawn. Plain `gh auth token` meets the
  shim's refusal and the placeholder login, but the real `gh` started this
  way with `--user <your login>` reads your keyring and prints your token
  into the session, even with the hook running. While the hook can't start,
  times out, crashes or is turned off, no Claude Code deny rule stands in
  front of any `gh auth` call, and auto mode's list of denied calls no
  longer names one. The poster doesn't catch a token copied into a post.
- The helper script, the gitconfig, `NODE_OPTIONS` and the Node program stay
  writable by your account, and `setup` and `refresh` write any Node, so only the next dry run
  refuses a changed Claude gitconfig.

## What the install checks

With the switch on and `claude` in the install list, before any write:

- `.pact/github.json` holds a `claude` app of the pin's exact shape (matching
  `gh-app.mjs`).
- `gh-app-claude.gitconfig` equals the text setup writes, which the install
  computes with its own copy of `gitconfigText` from `gh-app.mjs` (a test holds
  them equal), under its own Node, which must be an absolute path to a program
  called `node`. The dry run prints `gitconfig as expected: yes`, or `no`
  with the part that differs (node path, include list or other lines) and "run
  gh-app.mjs refresh", and refuses on a `no`. It never prints a line of the file.
- Your own `env` doesn't already set any of its keys, in any letter case
  (`Path` counts as `PATH`). The install never overwrites it.
- With the gh environment, its Node's path holds nothing `cmd` or PowerShell
  would read as more than a path. The shims and `claude.cmd` name that Node,
  so after a Node upgrade or move, run the install's apply from your own
  terminal; until then the guard denies every call, saying so.

Codex and Antigravity skip install-time pin and gitconfig checks so one config
works before every provider is pinned.

A `settings.json` that isn't strict JSON is never changed: the dry run warns that
the `env` keys and `PreToolUse` hook are not set, and the apply refuses.

## Turning it off

Set it to `false`, dry run, and apply on your word. The tool goes, and so do the
recorded `env` keys, Claude Code's `PreToolUse` hook entry (unless `signet` is
on), the `identity` block in `rules.json` (and `.pact/guard/` if `cleaner` and
`signet` are also off), and the
`Use your pinned GitHub App` rule in Codex and Antigravity `AGENTS.md`. A key or
hook you wrote yourself stays. A recorded key you changed shows as drift and the
apply refuses: put its value back, or follow [Updating later](install.md#updating-later).
A missing or changed gitconfig doesn't block this. The gh environment goes too:
its keys first, then its four files and its two folders; a folder holding a
file the pact didn't write stays, with a WARN naming the folder.
`~/.pact/gh-path.json` stays: `gh` mode and the git helper use it. So does
`~/.pact/gh-app-calls.json`, the count of `gh` runs; delete it yourself if you
want it gone.

## Rolling back

1. Set `agent-identity` to `false` in `~/.pact/config.json`, run the dry run and
   apply **at the newer commit first**, so Claude Code's `PreToolUse` hook
   entry and `.pact/guard/claude.mjs` (`claude.cmd`) (both unless `signet` is
   on), `env` keys, the `identity` block in `rules.json` (and `.pact/guard/` if
   `cleaner` and `signet` are also off), and the
   `Use your pinned GitHub App` rule in Codex and Antigravity `AGENTS.md` are
   removed cleanly. An older installer knows neither
   `claude.mjs` (`claude.cmd`), nor the `identity` key in `rules.json`, nor
   `settings-env` in `harnesses/known.json`, refuses `agent-identity` when
   unsupported, and ignores `identityEnv`. An installer from before the gh
   environment leaves `GH_CONFIG_DIR`, the four token keys, `PACT_GH_PROVIDER`
   and `PATH` in `settings.json`, and deletes the files they name, so turn
   the switch off at this commit first.
2. Take `agent-identity` out of `~/.pact/config.json` when rolling back to a
   commit before it existed.
3. Run the four rollback checks in
   [Roll back to an older version](install.md#roll-back-to-an-older-version)
   before any checkout.
4. Revert or check out the verified commit, run the dry run, and apply on your
   go-ahead (re-enabling `agent-identity: true` afterward if rolling back only
   this feature onto a commit that supports it).

## Retiring an app

1. For Claude Code, turn `agent-identity` off and apply first: `forget` refuses
   while `settings.json` `env` points at `gh-app-claude.gitconfig`.
2. Delete the app's key in the app's settings on GitHub.
3. From the clone, run `node pact/tools/gh-app.mjs forget --provider <provider>`
   (for `claude`, `codex` or `antigravity`). It revokes the cached tokens and
   deletes the key and tokens from the store in use, the pin entry and the
   gitconfig. On a machine where it can't reach the store, remove them
   [by hand](#where-the-key-is-kept).
4. Uninstall the app, which revokes every live token.

## A leaked key

In this order:

1. Uninstall the app on GitHub. That cuts every live token, the leaker's included.
2. Generate a new key. GitHub needs one before the old one can go.
3. Delete the old key on GitHub.
4. Install the app again on all your repos.
5. Run `gh-app.mjs setup --provider <provider> --app-id <n> --key <downloaded .pem>`
   with the new key, adding `--store file` if the key folder is in use. It
   replaces the key in the store and revokes the cached tokens. On another
   machine that kept the old key, run `forget`, or remove it
   [by hand](#where-the-key-is-kept).
6. On each repo the app was installed on, check the deploy keys, webhooks,
   collaborators and visibility. A key holder mints without the helper, so
   the never list doesn't bind it, and what it set up there outlives its
   tokens.

Between steps 1 and 3, every repo answers "not installed", so git pushes go
out with your own credentials: do steps 2 and 3 right after step 1. From step
3, every mint fails closed. Use this order for any suspected leak: a personal account
keeps no record of a key's use. After an account compromise, do it for each app,
then delete every key on the app but the one whose fingerprint setup printed, and
check its permissions and that its webhook is still off.
