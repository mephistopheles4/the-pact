# The agent identity switch

`agent-identity` in `~/.pact/config.json` is `true` or `false`, `false`
when unset; the builder's Settings dialog shows it. A project configuration may
not set it, and no preset or builder file turns it on. While it is on, agent
sessions in Claude Code, Codex and Antigravity reach GitHub as a GitHub App you
create under your own account or an organization's, one app for each harness (provider `claude`,
`codex` or `antigravity`). The app's name is yours to choose: the examples use
"Mephisto's Homunculus" for Claude Code, "Mephisto's Wagner" for Codex and
"Mephisto's Euphorion" for Antigravity, and nothing in the pact names them.

The app's tokens come from the gh extension
[gh-app-auth](https://github.com/AmadeusITGroup/gh-app-auth), which the install
puts in and configures. The pact itself makes no token: it keeps the config,
the pin and a few checks. The pact uses only gh-app-auth's `exec` and its git
credential helper.

<!-- toc -->

- [Setting it up](#setting-it-up)
  - [An organization's app](#an-organizations-app)
  - [Another account](#another-account)
- [Where the key is kept](#where-the-key-is-kept)
- [How a session reaches GitHub](#how-a-session-reaches-github)
- [What it does](#what-it-does)
- [What it doesn't stop](#what-it-doesnt-stop)
- [Publishing to a Codex site](#publishing-to-a-codex-site)
- [Turning it off](#turning-it-off)
- [Rolling back](#rolling-back)
- [Retiring the old gh-app keys](#retiring-the-old-gh-app-keys)
- [A leaked key](#a-leaked-key)

<!-- /toc -->

## Setting it up

You need GitHub CLI (`gh`), signed in as you, in your own terminal. For each
provider you use:

1. **Make the app** on GitHub, under your own settings, or the
   organization's, Developer settings, GitHub Apps. Turn the webhook off and subscribe to no events. Give it
   repository permissions on contents, pull requests and issues (read and
   write) and metadata (read): the pact's steps use those. You may grant
   more; every token the app gets carries every permission you grant it.
   Pushing a change to a workflow file (`.github/workflows/`) needs
   `workflows` (write). With it, whoever holds a token can push a branch whose
   changed workflow runs before anyone approves it, with permissions that
   workflow sets for itself and the Actions secrets, cloud sign-ins and
   self-hosted runners open to that run.
   Keep it private unless it must work on
   [another account](#another-account). Use an app you own, or one an
   [organization](#an-organizations-app) owns. With a person's app, only the
   comments of the person who owns it count as the owner's words, so don't use
   someone else's. With an organization's, only yours do.
2. **Make a fresh private key** on the app's page. GitHub downloads it as a
   `.pem` file.
3. **Install the app** on selected repositories or on all of them. On all of
   them, you accept that a token that leaks reaches every repository the
   installation covers, for the hour it lives, bounded by the permissions
   you granted the app and your rulesets, and further if you granted
   `workflows` (step 1).
4. **Turn the switch on and run the dry run.** Set `"agent-identity": true`
   under `settings` in `~/.pact/config.json`, or tick it in the builder's
   Settings, then run the
   [dry run](install.md#4-run-the-dry-run-and-read-it). For each provider with
   no gh-app-auth config yet, its `Agent identity:` block prints the setup
   command, with the pattern filled in.
5. **Run setup** with that command, in your own terminal, not in a session: the
   guard denies it there. For Claude Code it reads:

   ```sh
   GH_APP_AUTH_CONFIG=~/.pact/gh-app-auth/claude.yml gh app-auth setup --app-id <app id> --key-file <key file> --patterns <pattern the dry run prints> --name <app slug>
   ```

   ```powershell
   $env:GH_APP_AUTH_CONFIG = "$HOME/.pact/gh-app-auth/claude.yml"; gh app-auth setup --app-id <app id> --key-file <key file> --patterns <pattern the dry run prints> --name <app slug>; Remove-Item Env:GH_APP_AUTH_CONFIG
   ```

   `<app id>` is the App ID on the app's page on GitHub, and `<app slug>` its
   name as the app's address shows it (`github.com/apps/<app slug>`). The
   `<owner>` in the pattern is the account that owns the app, the organization
   for an organization's app. Codex's
   is the same with `codex.yml`. Antigravity's is the same command with no
   variable: its app lives in gh-app-auth's default config.
6. **Check the key's place:** run `gh app-auth list --format json` with the same
   variable, and check that the app shows `private_key_source: keyring`.
7. **Delete the downloaded `.pem`.**
8. **Run the dry run again, and apply** on your go-ahead. The apply's identity
   step checks each app and writes what the rest of this page describes. Then
   restart open sessions.

Claude Code's config is required while the switch is on: without it the dry
run prints the setup command and refuses. Codex and Antigravity are set up once
their config exists; until then the dry run names each with its setup command,
and their sessions keep your own login. Claude Code cloud
(`CLAUDE_CODE_REMOTE` set) is never set up.

### An organization's app

An organization never writes a comment, so with its app the words that count
are one person's: the account `gh` is signed in as at the first apply. Nobody
else in the organization counts, whatever their role. The apply's identity step
prints who it took:

```text
the organization example-org owns the app; only jo's comments count as the owner's words. If that isn't you: sign gh in as yourself, move ~/.pact/github.json aside, and apply again.
```

- **Read that line.** At the first apply nothing else checks the account, so a
  shared login that `gh` was signed in as becomes the person. The same holds
  whenever the pin is made again: after a rollback, after turning the switch
  off and on, or when the file can't be read; and at the first apply that names
  a person, for an organization's app already set up.
- **Later applies hold the person** by account id. With `gh` signed in as
  someone else, the apply refuses and leaves the pin as it was. A new login on
  the same account is taken up.
- **It is per computer.** A colleague who sets up the same app on their own
  computer is the person there, and only there.
- **If a company manages your login,** whoever runs its sign-in system may be able
  to sign in as you, and what they write then counts as yours.
- **Colleagues can edit your comments,** in a repository they can write to, and
  GitHub still shows you as the author. So the poster takes only a comment of
  yours that GitHub doesn't show as edited. To fix one, post a new one.
- **The organization's owners can write as its app,** since they can make a key
  for it. They can also do whatever the app is allowed to do in every repository
  it is installed on, yours included. So what the app posts never confirms a read-back, and one you confirmed
  only in chat normally stays pending, which holds up no work. A plain "yes" in
  your own comment doesn't move it either: that takes a whole decision in
  [the poster's layout](poster.md#ask-items-and-the-read-back), typed by you.
- **The app's pull requests still count as insiders' code,** so whoever can
  make a key for the app can open one that a session checks out and runs.
- **GitHub may hide a private app** from a member who doesn't manage it. The
  apply then refuses: ask an owner of the organization to make you a manager of
  the app.
- **Nobody has tried this with a real organization yet.** The tests use
  stand-ins for GitHub, so the first organization to use it is the first live
  run.

### Another account

Where the app works is GitHub's to say. To have it work on an organization's
repositories, or another person's, install it there. Nothing changes on this
computer. Sessions can then read, push to and change what that installation
covers, with every permission the app holds, so install it on selected
repositories.

GitHub installs a private app only on the account that owns it, so first make
the app public, on its page under Advanced. Then anyone can install it on their
own account. That gives them no key, no token and no access to your
repositories, but the app works there too: a session that names such a
repository can post or push there, your private code included, with no prompt in
Codex and Antigravity, and you couldn't delete it. You can't make the app private again while it is installed on
another account.

## Where the key is kept

gh-app-auth keeps each app's key in the platform's keyring: Credential Manager
on Windows, your default keychain on macOS, a Secret Service such as
gnome-keyring on Linux and WSL. Its item is named `gh-app-auth:<app slug>`.

- **The keyring only.** The apply refuses unless the key lives only in the
  keyring: an app whose key is kept elsewhere, or a file in gh-app-auth's own
  folder, `~/.config/gh/extensions/gh-app-auth/`, that the install didn't
  write, is refused, naming the file's path, never its content.
- **A Linux session with no D-Bus session bus** has no Secret Service, and the
  apply refuses: start one (gnome-keyring or KeePassXC) in a desktop session,
  rerun setup, and apply again.
- **Every keyring lets a program running as you read the key** without a
  prompt.

## How a session reaches GitHub

The rendered rule `Use your pinned GitHub App` tells each session how.

- **Claude Code and Codex.** GitHub reads and PR work run as
  `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`; gh-app-auth
  makes a token for that one call. git to github.com over HTTPS just works, as
  the app. A plain `gh` fails with 401 on purpose: it finds a placeholder login.
- **Antigravity**, which has no environment of the install's, uses two forms,
  the same in PowerShell and POSIX shells, each as its own command:
  `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>` for gh, and
  `git -c "include.path=<home>/.pact/gh-app-antigravity.gitconfig" <args>` for
  every git command, that `-c` first, its value one token. The rules file
  carries your home's literal path, and the dry run warns that it does. Bare
  `gh` and `git` are denied there; `gh help`, `gh --version`,
  `gh app-auth list`, `git --version` and `git help` run as they are.
- **Posts** go through the poster, which posts as the app: [the poster as an
  agent app](poster-app.md).
- **Other hosts.** The agent gitconfig clears every credential helper but
  gh-app-auth's, so git in a session has no credential for another host. To
  give it one, add a `[credential "https://<host>"]` section below the
  gitconfig's marker line.

## What it does

The apply's identity step runs once for each provider it sets up, after the
apply's own writes, with your own environment, which gh needs to find your
login. An apply that an agent session runs finds your login too: the install
takes the session's placeholder login out before the step. Every refusal names
what failed, then a `NEXT:` line; none prints a token, a key or a file's content.

- **gh-app-auth, pinned.** It runs
  `gh extension install AmadeusITGroup/gh-app-auth --pin v0.2.0` under your own
  gh login, then checks that gh records a pinned install of that tag. An
  install that isn't pinned is removed and installed again. It hashes the
  binary and compares the hash with the sha256 the pact pins for your OS and
  architecture; on a mismatch it removes the extension and refuses. Moving to
  a newer release is a pact change that bumps the tag and the digests together.
- **The app, checked.** `gh app-auth list --format json`, under the provider's
  config, must show exactly one app, named by its slug, with its key in the
  keyring. Then, as you, it reads `users/<slug>[bot]` and `apps/<slug>`: the
  app's id must be the config's, with no webhook event. The account that owns
  the app is the owner the pact pins, and the step prints it. Where that is an
  organization, it also reads `user`, the account `gh` is signed in as, keeps
  its login and id as the pinned person, and
  [prints it](#an-organizations-app). It takes whatever
  permissions you granted the app. Nothing checks that the app is yours, so read
  the account the step prints.
- **Its config, rewritten.** Setup always records one account and the number of
  the app's installation there. The apply writes one entry in its place, for all
  of github.com with no number (`installation_id: 0`), so gh-app-auth asks
  GitHub for the repository's installation on every call, and fails where there
  is none. It looks up the name in the address, so git gets no login as the app
  for a repository's wiki or for Git LFS, whose addresses GitHub knows no
  repository by. What setup wrote is kept in `~/.pact/gh-app-auth/setup/`, for
  [rolling back](#rolling-back).
- **One read as the app,** at the end, through `exec`, on the pact clone's own
  repository (or `the-pact` under your account). The step prints whether that
  installation covers selected repositories or all of them. If the read fails,
  it warns and says what to do next, and the apply goes on: there may be no such
  repository, the app may not be installed there, or its key or config doesn't
  work.
- **The pin, `~/.pact/github.json`:** as `owner`, the login and id of the
  account that owns the apps; for an organization's, as `person`, yours; and for
  each provider its app id, slug, bot login and bot id. With no `person`, the
  owner is the person whose words count. The poster and the tracker-authors
  checker read it. Every provider's app must be under the same owner.
- **The agent gitconfig, `~/.pact/gh-app-<provider>.gitconfig`:** your own
  `~/.gitconfig` (and `~/.config/git/config` where it exists) included, then
  the bot as `user`, `author` and `committer`, with `commit.gpgsign = false`,
  then an empty `credential.helper` that clears every helper set before it,
  then gh-app-auth's helper, by absolute path, for `https://github.com` alone,
  with `useHttpPath = true`. The pact clears every other helper so git never
  falls back to you. Your own lines below its last line,
  `# pact: the lines below are yours; setup and refresh keep them`, are kept,
  but the apply refuses a `[credential]` section there, unless it names an
  https URL for one host other than github.com, a `[url]`, `[http]`,
  `[include]` or `[includeIf]` section,
  `core.askPass`, `core.sshCommand`, or a key before any section. The file is
  written to a temp file first and read back under the agent environment: git's
  effective helpers must be the empty reset and gh-app-auth's helper alone, or
  the apply refuses and leaves the old file as it was.
- **The record, `~/.pact/identity.json`:** for each provider, the sha256 of the
  gitconfig's pact part and of its gh-app-auth config, which the guard
  compares before each call, and under `programs` the absolute paths of the gh
  (the file its links lead to) and the gh-app-auth the step ran, which the
  poster runs.
- **With no prompt, and in Codex outside the sandbox.** Inside Codex's sandbox gh and
  git's credential helper can't reach gh-app-auth, so for Codex the install
  writes `~/.codex/rules/pact-identity.rules`: `gh app-auth exec --repo …` and
  `git push`, `git fetch` and `git pull` run outside the sandbox. The file
  also keeps Codex's rules on `git` and `gh`, yours included, to the plain
  names. A rule of yours on `git` or `gh`, a `forbidden` one included, doesn't
  cover a path to it, `./git` or `git.exe`: add a pattern for each spelling it
  must cover, on Windows with each slash. A copy of the program elsewhere still
  isn't covered. For
  Antigravity it sets two grants, as `command(regex:^...$)`, in
  `~/.gemini/antigravity-cli/settings.json` (`permissions.allow`) and in
  `~/.gemini/config/config.json`. They take away the prompt for its gh form on any one
  repository, whoever owns it, and for push, fetch and pull in its git form
  (plus the anchored `poster.mjs` grant when the poster tool is on, which takes
  the poster's path in straight quotes, or bare where your rules file gives it
  bare),
  keeping every no-parenthesis command it previously accepted and allowing
  parentheses only inside matching straight quotes (allowing the other quote
  kind inside, never `;`, `&`, `|`, `` ` ``, `$`, `<`, `>`, line breaks, or
  escaped/curly quotes of the enclosing kind),
  normalizing prior and hand-copied variants without duplicates, and drops any
  grant naming the retired `gh-app.mjs`; your other grants and keys stay. A
  `settings.json` that is not valid JSON is left untouched with a warning.
  Commits and the rest of git stay under each harness's own sandbox and approval,
  which keep `.git`
  read-only, so Codex asks before a commit. The guard reads each call before
  either runs, and refuses `rebase -x`, `--upload-pack` and `--receive-pack`.
  Turning the switch off removes the rules file and those grants, but not from a
  file the install can't change, such as one you reach through a link. While the
  switch is off, each install names in a `WARN:` line every file that still holds
  them, or grants like them, and leaves it to you: no record says who wrote a
  grant. Antigravity
  reads its grants when a session starts, so restart open Antigravity sessions
  after an apply that changes them.
- **The environment.** Claude Code's `settings.json` `env`, and for Codex
  `~/.codex/config.toml`'s `[shell_environment_policy.set]` table
  ([Codex's shell environment policy](install.md#codexs-shell-environment-policy)),
  get `GIT_CONFIG_GLOBAL` (the agent gitconfig), `GIT_TERMINAL_PROMPT=0`,
  `GCM_INTERACTIVE=never`, an empty `GIT_ASKPASS`, `GIT_CONFIG_COUNT` and
  `GIT_CONFIG_PARAMETERS` (empty, so git reads no setting another program put
  in the environment), `GH_CONFIG_DIR` (the
  pact's gh config folder, `~/.pact/gh-config`, whose `hosts.yml` holds a
  placeholder login), `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` and
  `GITHUB_ENTERPRISE_TOKEN` (empty), and `GH_APP_AUTH_CONFIG` (the provider's
  gh-app-auth config). Antigravity gets none. The install records each key and
  never overwrites one you set; the dry run names the values that hold your
  home, never prints them. Where no agent gitconfig exists yet, the apply first
  writes one holding the helper reset alone, before the keys that name it.
  After an apply that changes them, restart open sessions: they keep the
  environment they started with.
- **No other `GH_APP_*` key.** The apply refuses a harness environment that
  sets a `GH_APP_*` key other than `GH_APP_AUTH_CONFIG`, and warns when your
  own shell sets one, since the sessions it starts inherit it. Each names the
  key, never its value.
- **URL rewrites.** The dry run warns when your global git config rewrites
  github.com addresses (`url.*.insteadOf`), since git then sends those pushes
  another way, as you.
- **The guard.** With the switch on, `~/.pact/guard/rules.json` holds the
  identity rows, and every harness's hook reads them
  ([the guard](install.md#the-guard-across-harnesses)). They deny:
  - `git -c`, `git clone -c` or `--config`, and a `git config` write, on
    `credential.`, `url.`, `http.`, `include`, `remote.`, `branch.`, `alias.`,
    `core.askpass` and `core.sshcommand`, a section removed or renamed that
    holds one, `git config --edit`, and `git --config-env`; a plain write of a
    remote's `https` address, or of a branch's `remote`, `merge` or
    `description`, passes, and in Antigravity its exact
    `-c "include.path=<the agent gitconfig>"` passes;
  - a command that sets or clears a `GIT_CONFIG*`, `GIT_SSH*`, `GIT_ASKPASS`,
    `SSH_ASKPASS` or `GIT_SSL_NO_VERIFY` variable, `GH_CONFIG_DIR`, `GH_HOST`,
    a token key, or any `GH_APP_*` key, read in `NAME=` before a command,
    `env`, `export`, `unset`, `$env:NAME =`, `Set-Item` or `Remove-Item` on
    `Env:`, and `[Environment]::SetEnvironmentVariable`; `env -i` too;
    `env -u GH_APP_AUTH_CONFIG` for one start of `agy` passes;
  - every gh-app-auth subcommand but `exec` (with only `--repo` before `--`),
    `list` and help, however gh-app-auth is run; an `exec` whose child isn't
    `gh`; and `git credential fill`, `approve` and `reject`, `git
    credential-<helper>`, and any `git-credential-*` program;
  - `gh auth token`, `login`, `logout`, `switch`, `refresh`, `setup-git` and
    `git-credential`, `-t` after `gh auth`, and a `gh config` call naming
    `oauth_token`;
  - `gh extension install`, `upgrade` and `remove`, `gh alias set`, `import` and
    `delete`, and `gh config set`;
  - a command naming the keyring item prefix `gh-app-auth:`, gh-app-auth's
    extension folder, or the installed key store.

  Before every shell call, in each harness set up, the hook also checks the
  state the install wrote, with no command parser: the record, the agent
  gitconfig a regular file whose pact part has the recorded sha256 and whose
  own lines pass the rule above, the provider's gh-app-auth config byte for
  byte as recorded, and no other `GH_APP_*` key. In Claude Code, on its own
  environment, and in Codex, on `~/.codex/config.toml`: the keys as written,
  `GIT_CONFIG_SYSTEM` unset, the gh config folder holding the placeholder alone; in Codex also
  `allow_login_shell = false`, no `include_only` or filter dropping a key, and
  no project `.codex/config.toml` between the call's folder and its
  repository's root that sets the shell's environment. In Antigravity,
  `GH_APP_AUTH_CONFIG` unset. A difference denies every call, naming the key
  or file, never a value, until you run the dry run and apply in your own
  terminal and restart the session. `GIT_CONFIG_SYSTEM` alone is one no
  install clears: take it out of whatever sets it and start a new session. In
  Antigravity the hook also denies a gh
  or git call not in its form, and a chained call holding `poster.mjs`, the gh
  form, or `git fetch`, `pull` or `push` in the git form (with a `NEXT:` line),
  while leaving local git (`status`, `add`, `commit`) in a chain alone.
- **The upgrade from gh-app.** An install from before this one kept its own
  helper, `gh-app.mjs`. The apply removes `~/.pact/tools/gh-app.mjs`,
  `~/.pact/gh-path.json`, `~/.pact/gh-app-calls.json`, the shim folder
  `~/.pact/gh-shim` once empty, the old helper line in each agent gitconfig,
  and the `PATH` and `PACT_GH_PROVIDER` keys it recorded, and lists each in the
  dry run. It names the old key folder `~/.local/share/the-pact-gh-app/` where
  it exists and leaves it, with your keys, to you:
  [Retiring the old gh-app keys](#retiring-the-old-gh-app-keys).
- **Left alone.** Your terminal, and gh's own login.

## What it doesn't stop

The guard is a speed bump against a session's mistakes, not a gate
([ADR 0175](adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
Your own login and credentials stay on the machine, and these routes stay open:

- **SSH remotes and your URL rewrites** push with your SSH key, as you; the
  commit is still the bot's. Set the remote to the repository's HTTPS URL to
  push as the app.
- **A token `exec` hands its child** carries every permission the app holds,
  on every repository its installation covers, for about an hour. A command
  the child runs can print it into the transcript, and from there it can reach
  a hand-off, a record, a post body, or the `gh` error line the poster prints;
  the poster's scan doesn't see it. The permissions you granted the app
  bound what such a token can do, and the installation's repositories bound
  where it reaches. The app is yours, and so is the choice: you
  accept that a token that leaks carries every permission you granted and
  reaches every repository the installation covers, for its hour, bounded by
  those permissions and your rulesets. If you granted `workflows`, a leak
  reaches further: [step 1](#setting-it-up) says how far.
- **A Claude Code or Codex session that loses `GH_APP_AUTH_CONFIG`** acts as
  Antigravity's app, whose config is gh-app-auth's default. The state check
  denies the next shell call.
- **A session can start Antigravity** with that variable cleared for the one
  command (`env -u GH_APP_AUTH_CONFIG agy`), which Antigravity needs to work
  there. It then acts as the app its home's config names, or none. If its hook
  doesn't run and the session's other variables don't reach it, its git and gh
  act as you, as in any `agy` you start.
- **A plain `git config` write** can point a remote at another `https`
  address, or a branch at another remote. `git remote set-url` and
  `git branch --set-upstream-to` can too.
- **A change the rows don't read:** cmd's `set NAME=`, a variable set inside a
  script file or a program before it starts gh or git, a command inside another
  shell's string, and another spelling of a program. In Codex, a `-c` override
  or a profile on its own command line, read after `~/.codex/config.toml`.
- **Git settings a Codex session inherits** in `GIT_CONFIG_COUNT` or
  `GIT_CONFIG_PARAMETERS` aren't refused: with the empty keys from Codex's
  table, git in its shells reads none of them. That rests on Codex laying the
  table over what it inherited, and on a restart after the apply: the guard
  passes a session left open during it, which may still hold them. The numbered
  `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>` variables stay in the shell,
  where a command can print them, and the poster's scan doesn't check the values.
- **Protective git settings another program adds** go too. Claude Desktop's
  built-in terminal sets some, such as `safe.bareRepository=explicit`, and git
  in the shells of a `claude` started there doesn't read them.
- **`wsl gh` and `wsl git`** run with WSL's own login and git config.
- **A proxy or an extra certificate authority** in the environment can read
  gh-app-auth's, gh's and git's traffic, tokens included.
- **The Write and Edit tools** reach `~/.pact` and gh-app-auth's configs
  unchecked; the state check denies the next shell call once one changed.
- **Your own `gh` login and git credentials,** and the app's key, can be read
  by any program running as you.
- **While Antigravity can't start its hook,** or the hook times out, no row
  stands in front of a call. In Claude Code (2.1.295 or later) and Codex (0.173.0 or
  later) the call is blocked instead.

[The threat model](threat-model.md#what-leaves-the-machine) lists them in full
under `Who counts as you`.

## Publishing to a Codex site

The ChatGPT app gives Codex git settings that sign in to your Codex sites.
With `agent-identity` on, git in a chat's shell reads none of them, so
`git push` to a Codex site from a chat finds no sign-in and fails. Publish from the app itself,
whose own git runs keep the settings.

## Turning it off

Set it to `false`, dry run, and apply on your word. The apply removes what the
switch wrote: the recorded `env` keys still at their recorded values, the agent
gitconfigs, `~/.pact/github.json`, `~/.pact/identity.json`, every identity row
and the state check, the `identity` block in `rules.json` (and
`.pact/guard/` with Claude Code's `PreToolUse` entry when no other switch needs
them), and the `Use your pinned GitHub App` rule. A recorded key you changed
shows as drift and the apply refuses: put its value back, or follow
[Updating later](install.md#updating-later).

It leaves gh-app-auth, its configs and its keyring items, and prints the steps
to remove them yourself: `gh app-auth remove --app-id <app id>` for each config
(with `GH_APP_AUTH_CONFIG` naming Claude Code's or Codex's), then
`gh extension remove app-auth`. The install never deletes a key.

## Rolling back

To go back to a version whose gh-app-auth config names one account (1.2.0 or
older), first put back what setup wrote, with this one command in your own
terminal. Open sessions then refuse commands until the older version's apply:

```sh
cd ~/.pact/gh-app-auth/setup && for p in claude codex; do [ ! -f $p.yml ] || cp $p.yml ../$p.yml; done; [ ! -f antigravity.yml ] || cp antigravity.yml ~/.config/gh/extensions/gh-app-auth/config.yml
```

```powershell
$s = "$HOME/.pact/gh-app-auth/setup"; foreach ($p in 'claude', 'codex') { if (Test-Path "$s/$p.yml") { Copy-Item "$s/$p.yml" "$s/../$p.yml" } }; if (Test-Path "$s/antigravity.yml") { Copy-Item "$s/antigravity.yml" "$HOME/.config/gh/extensions/gh-app-auth/config.yml" }
```

The app then works on that one account only. If you installed the app again
since you last ran setup, the kept number is old: run the older version's setup
command instead.

An organization's app needs one more look. A version from before the pin named a
person refuses a pin that does: its poster and its checker stop until its own
apply rewrites the file without the person. The next apply of a newer version
picks the person again, so read [the line it prints](#an-organizations-app).

To go back to a commit from before gh-app-auth:

1. Turn `agent-identity` off and apply **at the newer commit first**, so its
   environment keys, gitconfigs and rows go cleanly.
2. Run the four checks in
   [Roll back to an older version](install.md#roll-back-to-an-older-version)
   before any checkout. If one fails, never run that commit's installer: stop
   and ask.
3. Check the older commit out, run its dry run, and apply on your go-ahead.
4. Turn `agent-identity` back on there. The old gh-app setup still finds its
   keys, as long as you kept them.

Keep the old gh-app keys, in every store and on GitHub, until an agent push
and a pull request have worked as the app in every harness you use. Deleting
them is the one step that can't be undone: once the old key is gone, a
rollback needs a new gh-app setup with a new key. gh-app-auth and its keyring
items can stay during a rollback; the old pact never calls them.

## Retiring the old gh-app keys

Only after an agent push and a pull request have worked as the app in every
harness you use, and on your own sign-off, remove every item named
`the-pact/gh-app/<provider>/…`:

- Windows: Credential Manager, under Windows Credentials, Generic Credentials.
- macOS: `security delete-generic-password -a the-pact -s the-pact/gh-app/<provider>/key`,
  and the same for each `the-pact/gh-app/…` item Keychain Access lists.
- Linux with a Secret Service: `secret-tool clear pact-store the-pact`.
- The key folder, where it exists: delete `~/.local/share/the-pact-gh-app/`.

Then delete each app's old private key on its GitHub page. The apply prints
these steps while an old install's files remain.

## A leaked key

In this order:

1. Uninstall the app on GitHub, on every account it is installed on. That cuts
   every live token, the leaker's included. Where another account's owner must do
   it, or you can't tell where the app is installed, go straight on: the key
   works there until step 3, and a token already made for up to an hour.
2. Generate a new key. GitHub needs one before the old one can go.
3. Delete the old key on GitHub.
4. Install the app again on each account, on selected repositories or on all of
   them.
5. Run setup again for that provider with the new key file, in your own
   terminal, check that `gh app-auth list --format json` shows the key in the
   keyring, delete the `.pem`, and run the dry run and apply.

Once step 1 is done everywhere, every token fails, and nothing falls back to your login. Use this
order for any suspected leak: a personal account keeps no record of a key's
use. After an account compromise, do it for each app, then delete every key on
the app but the new one, and check its permissions and that its webhook is
still off.
