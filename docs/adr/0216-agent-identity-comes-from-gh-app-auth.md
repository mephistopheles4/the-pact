# Agent identity comes from gh-app-auth, and the pact keeps only config

PACT-287. Replaces ADR 0162, the switch that installed the pact's own helper; ADR 0192, a session's identity from its environment; ADR 0197, the `gh` environment on every harness and OS; and ADR 0202, the guard that read the repo's config. Amends [ADR 0163](0163-an-agent-apps-text-is-data-and-its-prs-count.md), [ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md), [ADR 0203](0203-the-app-acts-where-it-is-installed-and-nothing-falls-back.md) and [ADR 0204](0204-secrets-live-in-the-platforms-store.md).

## Decision

- **gh-app-auth holds the key and mints the tokens.** With `agent-identity` on, the apply installs the `gh` extension gh-app-auth, at a pinned release whose binary it hashes against a sha256 per OS and architecture. The pact's own helper, `gh-app.mjs`, its `gh` shim and its recorded `gh` are gone, and the key store has no namespace for it.
- **The owner sets each app up; the install checks and writes config.** The owner runs gh-app-auth's setup for each provider, in their own terminal, with the key kept in the keyring. The apply checks the app against GitHub, then writes the pin, each provider's agent gitconfig, the identity record `~/.pact/identity.json` and the harness's environment. It never handles the key.
- **One config per provider.** Claude Code's and Codex's configs sit under `~/.pact/gh-app-auth/`, named by `GH_APP_AUTH_CONFIG` in the session's environment. Antigravity, which has no environment of the install's, uses gh-app-auth's default config. Each config holds one app.
- **GitHub alone decides where the app works.** gh-app-auth's setup records one account and its installation's number. The apply writes one entry for all of github.com with no number, so gh-app-auth looks up the repository's installation on every call. The pact keeps no list of accounts and checks none: adding an account means installing the app there. The apply's one read as the app only warns when it fails.
- **gh runs as the app only through `exec`.** A session runs `gh app-auth exec --repo github.com/<owner>/<repo> -- gh <args>`. In Claude Code and Codex a plain `gh` finds the pact's placeholder login; in Antigravity the guard denies it. git to github.com runs as the app through the agent gitconfig, whose only credential helper is gh-app-auth's: over HTTPS to github.com nothing falls back to the owner, while an SSH remote or one of the owner's URL rewrites still pushes as the owner.
- **The guard checks state, not commands, for identity.** The identity rows deny the ordinary command shapes that would change who a session acts as. Before every call, for each provider the install set up, the hook compares the record, the agent gitconfig, the provider's config and the harness's environment with what the install wrote, and denies every call on a difference. In Antigravity the guard passes `gh` and `git` only in their exact forms. The identity parser, the plain-text `.git` readers and the Antigravity rewrite are gone.
- **The poster runs the recorded programs.** In app mode it runs gh-app-auth and `gh` by the absolute paths the install recorded under `programs` in `identity.json`, never by name, and so never through `gh`'s extension dispatch. It reads the pin in the `.pact` folder it is installed in, and stops (`pin/check`, `pin/elsewhere`) on a pin found only under another home. Before each post it checks that the provider's config names the pin's app; it doesn't check the pin against GitHub on each post.
- **Every identity row follows the switch.** Turning `agent-identity` off removes the environment keys, the pin, the record, the agent gitconfigs and every identity row. gh-app-auth and its keyring items stay, and the dry run prints the owner's steps to remove them.

## Why

- **Less of the pact's own code touches the key.** Minting a token, keeping a key in three platforms' stores and caching tokens was the pact's largest piece of security code. A maintained tool that does only that, pinned by digest, leaves the pact with config, checks and guards.
- **The identity sits in the environment, not in a parser's verdict.** The parser judged each command's text, and every new spelling was a new gap. With the environment set, in Claude Code and Codex, an ordinary `git` call is the app's by default and a plain `gh` finds only the placeholder login, so the guard has only to notice what changes that. A command that changes its own environment can still reach the owner's login, which the threat model accepts.
- **State is easier to check than commands are to read.** The parser tried to predict, from a command's text, which repo a write would reach. The state check reads files and the hook's own environment, which no command spelling changes, and the rows that remain name keys and subcommands.
- **The poster's programs are the install's.** A program found by name could be one placed earlier on `PATH`, and an extension `gh` dispatches by name could be another binary. Running the recorded paths keeps the poster on the binaries the install hashed and checked.
- **The pin in the poster's own folder** keeps a variable that moves the home folder from pointing it at another pin.
- **One switch for all of it,** so off means the session is the owner again, with nothing of the identity left to read.
- **A switch of its own, not a name in the `tools` list.** It changes who a session counts as, so the owner reads it as one setting. A name in a list could arrive in a shared builder file or a preset. A project configuration may not set it either.
- **Codex gets `allow_login_shell = false`.** A login shell's profile runs after the environment is set, and can undo it: it can rebuild `PATH`, or export a token key or another config folder. With the setting off, Codex's shells load no login profile, the owner's own included, which is its cost.

## Considered and not taken

- **Keep `gh-app.mjs` and harden it.** It kept the key handling in the pact, on three platforms, with tests that needed a live keyring in CI.
- **The poster calls `gh app-auth exec` by name.** That form runs whatever `gh` and extension the session's `PATH` finds; the recorded paths don't.
- **Check the pin against GitHub on each post.** The install checks the app and its events; the state check holds the config's digest. A call per post added little to those.
- **Name each account at setup, and check the list in the install and the poster.** It repeated on the machine the access control GitHub already does, and adding an account took a new key and an apply.
- **Run `git` in the caller's folder to learn which repo a write goes to.** It runs config the repo controls.
- **Deny rules in the harness's settings, with no hook.** They can't scope by repo, name the way out, or read the pin.
- **A shell-profile line that sets Antigravity's environment.** The install would write the owner's shell profiles, and a sandboxed command can't read the PowerShell profile.
- **Refuse every write in Codex and Antigravity until an app is pinned.** An install shouldn't wait until each provider has an app, so those two keep the owner's login until theirs is set up.

## What it costs

- gh-app-auth is code that runs with the owner's rights and reads every app's key.
- Codex and Antigravity run the app's gh form and git's push, fetch and pull outside their own sandboxes with no prompt: the install writes Codex's rules file and Antigravity's two grants, and the guard reads each call first. Commits stay under each harness's own sandbox and approval, so Codex asks before a commit, and a pre-push hook in a repository the agent made itself runs outside the sandbox, which the owner accepts.
- gh-app-auth looks up the name in the address, so git gets no login as the app for a repository's wiki or for Git LFS.
- The apply no longer checks that the app is the owner's; it prints the account that owns it.
- For another account the app must be public. Anyone can then install it on theirs, and a session that names such a repository posts or pushes there as the bot, private code included. In Antigravity, as in Codex, the app's gh form runs with no prompt on every repository the app is installed on.
- A token `exec` hands its child can be printed by that child, into the transcript and from there into a post body or an error line.
- The install takes an app with whatever permissions the owner granted it, installed on all repositories or on selected ones; who holds that access is the owner's choice, made on the app's own page. The owner grants each app its permissions and installs it on all repositories, and accepts the risk: a token that leaks carries every permission the owner granted the app and reaches every repository the installation covers, for its lifetime, bounded by those permissions and the rulesets. With `workflows` among them, a leak reaches past both, to what a repository's Actions can reach, since a changed workflow can run from a branch before anyone approves it ([threat model](../threat-model.md#what-leaves-the-machine)).
- `wsl gh` and `wsl git` run with WSL's own login and config.
- `identity.json`, with its digests and `programs`, sits in `~/.pact`, which a process running as the owner can rewrite with the files it describes.
- The guard doesn't read a Codex `-c` override or a profile, chosen on Codex's command line or in its own config, cmd's `set NAME=`, or a variable set inside a script file.
- An SSH remote, or one of the owner's URL rewrites, still pushes as the owner; the commit stays the bot's.
- gh-app-auth, `gh` and git honour the proxy and certificate settings in their environment, so a proxy holding a certificate authority they trust reads the app's signed requests and its tokens.
- Antigravity relies on its exact forms: a script that runs `gh` or `git` outside `gh app-auth exec --repo github.com/<owner>/<repo> -- gh …` or `git -c "include.path=<the agent gitconfig>" …` runs them as the owner.
- The owner runs gh-app-auth's setup once per provider, and again for each new app.

The threat model lists these in full, under [What leaves the machine](../threat-model.md#what-leaves-the-machine) for the controls and under its accepted class Who counts as you for the residuals.

## What stays

- ADR 0163's rules for an agent app's text and PRs hold, with the pin read as this ADR says: a session counts an app as its own when the pin has an entry for its provider and `gh app-auth list` names that app.
- ADR 0175's frame holds: the guard catches mistakes and ordinary command shapes, not a session set on getting past it.
- The placeholder login and the empty token keys stay, beside `GH_APP_AUTH_CONFIG`.
- ADR 0203 holds: the app acts where it is installed, and over HTTPS to github.com nothing falls back to the owner. An SSH remote or one of the owner's URL rewrites still pushes as the owner.
- ADR 0204's key store stays for `signet` and `linear-app`.

## How this was decided

- **2026-12-23.** PACT-402: why the identity sits in the environment moved here from ADR 0192, which is deleted.
- **2026-12-24.** PACT-409: the page restates ADR 0203 as that page reads now.
- **2026-12-29.** PACT-512: the accepted risk of a leaked token says what `workflows` adds, since the permissions and the rulesets alone don't bound it.
