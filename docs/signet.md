# `signet`, secrets by reference

`signet` is an opt-in pact tool. It lets a session use a password or API key you keep in your password manager without seeing it. It runs the manager's CLI, Proton Pass's `pass-cli` or 1Password's `op`, as an agent identity of its own for each provider (`claude`, `codex`, `antigravity`, or a name you pick), and puts the secrets a command names into that one command's environment. [ADR 0205](adr/0205-sessions-reach-secrets-through-signet-by-reference.md) has the reasons.

**What leaves the machine.** signet fetches secrets from your password manager.

- With Proton Pass, each use's reason, and which items it used or listed the fields of, go there with it. `pass-cli`'s own telemetry is not documented.
- With 1Password, each provider's service-account token goes to 1Password on every `op` call, with the items each `run` reads or `list --item` names and the device and client details `op` sends. The reason stays on this machine. `op`'s own telemetry is not documented.

Each provider has an identity in your own account. What a session sees goes to its model provider (Anthropic, OpenAI or Google) with the rest of the session: the references it names, the vault, item and field names `list` prints, and any value that gets past masking. So turn it on yourself.

The commands here are for a POSIX shell. In PowerShell, write the script's path in quotes from `$HOME`: `node "$HOME/.pact/tools/signet.mjs" help`.

<!-- toc -->

- [Providers and their managers](#providers-and-their-managers)
- [Turning it on with Proton Pass](#turning-it-on-with-proton-pass)
  - [The file store](#the-file-store)
- [Turning it on with 1Password](#turning-it-on-with-1password)
- [After an update](#after-an-update)
- [Using it](#using-it)
- [What a session can and can't do](#what-a-session-can-and-cant-do)
- [The records](#the-records)
- [Forgetting and revoking](#forgetting-and-revoking)
- [A leaked token](#a-leaked-token)
- [Moving from a personal wrapper](#moving-from-a-personal-wrapper)
- [Turning it off](#turning-it-off)
- [Changing signet](#changing-signet)

<!-- /toc -->

## Providers and their managers

A provider is the name signet keeps an agent identity under: a harness's name (`claude`, `codex`, `antigravity`), or one you pick, such as `test-1p`. A name you pick is 1 to 32 lower-case letters, digits and dashes, starts with a letter and doesn't end with a dash. `pass-cli`, `op` and the Windows device names (`con`, `prn`, `aux`, `nul`, `com1` to `com9`, `lpt1` to `lpt9`) are reserved. Any other name refuses `provider`.

Each provider uses Proton Pass or 1Password, and keeps the manager it was set up with until you `forget` it. Two providers on different managers run side by side. `setup --manager proton-pass` or `setup --manager 1password` picks a provider's manager. With no `--manager`, setup uses the `password-manager` setting in `~/.pact/config.json`'s `settings`: `proton-pass`, the default, or `1password`. The setting is setup's default and nothing more. `run`, `list` and `status` take the provider's manager from the store, from whichever manager's token the provider holds. A project file that sets the setting is refused, and the builder's Settings shows it under signet.

Each manager has its own token for each provider, its own store item and its own saved program path, so one manager's token never goes to the other's program. A provider holds one manager's token at a time: while it holds the other's, or that manager's session or config folder is still there, `setup` refuses `manager/other`. To move a provider to the other manager, run `forget` for it, then `setup` with the new `--manager`. `status --provider <p>` prints `manager: <id>` first, or `manager: none` when the provider holds no token. `status` with no `--provider` prints one line per provider that may hold a token, custom ones included: `proton-pass`, `1password`, `none`, `unknown` when the store didn't answer, `locked` when the keyring is locked, or `both`. A provider that holds both managers' tokens refuses `manager/other` in every mode but `forget` and `help`: run `forget`, then setup again. When the store doesn't answer, `run` and `list` refuse `store`.

Every provider you set up joins what any session can reach: a session can name any provider. So give a custom provider's agent or service account a test-only vault and an expiry, and once its use is done, `forget` it and revoke the agent or service account.

## Turning it on with Proton Pass

1. **Make the agent identity** for one provider in your own Proton Pass account: `pass-cli agent create <name> --expiration <period> --vault <vault>`, or in the app. Grant it only the vaults or items it needs, as `viewer`, and never a vault one provider's model must not see. Any session can name any provider, so what a session can reach is every provider's grant together. Make one provider's now, and each of the others when you first use it.
2. **Add `signet` to `tools`** in `~/.pact/config.json` (or tick it in Scriptorium), then apply the install. It installs `~/.pact/tools/signet.mjs` and the key store beside it. The agent-identity switch doesn't turn it on.
3. **Run setup yourself, in your own terminal,** never through a session: `node ~/.pact/tools/signet.mjs setup --provider claude`. It finds `pass-cli` on `PATH`, passing over any `PATH` folder inside the folder you run it from, unless you run it from your home folder or a drive's root. Run from there, the path it prints is your check. To name it yourself, pass `--program <full path>`, which is taken wherever it is, that folder included (`--pass-cli` still works with Proton Pass); on Windows, give the drive and point it at `pass-cli.exe`. It prints the path and version it found before it asks for the token: if that is not the `pass-cli` you installed, or is a version manager's shim ([why](#after-an-update)), press Ctrl+C and name the real program with `--program`. Then it saves the path, which every later call runs, reads the access token with echo off, keeps it in your platform's secret store and logs in once. On Linux with no Secret Service, add `--store file`, which keeps the token and `pass-cli`'s own login key in files: read [what those files expose](#the-file-store) first.
4. **Check it:** `node ~/.pact/tools/signet.mjs status --provider claude`. Make sure the `pass-cli` path it prints is the one you installed. The version beside it is the one setup saw; an update doesn't renew it.

On Windows the store keeps the token with Enterprise persistence: a roaming profile, AppData folder redirection or the domain's Credential Roaming copies it off the machine, and setup and `status` say so in a `NOTE:` line. A token set up before this change moves there on its next write (for linear-app, its next mint). If one of those applies, keep the agent's grants narrow and rotate the token when you leave the domain.

If a call refuses `store-migrate`, the key store could not copy a Secret Service item to its new name. The old item is untouched and still read, so keep using signet; if it repeats, run `status` and tell the owner.

If a call refuses `store/locked` ("the keyring is locked"), the Secret Service on Linux could not read or change what it holds: unlock the keyring in your desktop session or your own terminal, then run the same command again. A token there stays until then, and `forget` says it did not finish. On Linux, `dbus-send` is what asks whether the keyring is locked. With `--store file` in use, `forget` finishes beside a locked keyring that lists no token of the provider, and a `NOTE:` line says one may still be there.

A keyring that doesn't answer makes the login fail: `pass-cli` keeps the key that encrypts its session there. On Linux that is the kernel's own keyring, not the Secret Service, so a headless machine may have it and a container may not. signet keeps that key in a file only on Linux after `setup --store file`, and never falls back to one.

### The file store

`setup --store file` works on Linux only. It covers every provider on the machine, and keeps two things in files only you can read:

- **The token,** in clear text, in `~/.local/share/the-pact-signet/`.
- **`pass-cli`'s login key,** with Proton Pass, in `~/.local/share/the-pact-signet-data/<provider>/session/.session/local.key`, beside the session it encrypts.

Any program running as you can read both, and so can whoever holds a backup of those folders. The key opens everything in the session folder: the live session (about two hours), part of the token, and the keys of every vault the agent can reach. A copy keeps those vault keys after the session ends, and after you forget or revoke the agent. They open nothing without the encrypted items, which are at Proton.

Use it only where your home is on a local disk, not a network or synced folder or a Windows drive under `/mnt/`, and never with `HOME` inside a repository. Leave both folders out of your backups if you can.

If you set it up before signet kept the login key in a file, the next `run` or `list` logs in again and makes the file: you do nothing. To go back to a Secret Service, `forget` every provider, then run setup without `--store file`.

**When setup's login fails,** the provider is left with no token, an earlier working one included: setup writes the new token over the old one, and deletes it when the login (`pass-cli`) or `whoami` (`op`) then fails. Run setup again with a good token. A refusal before that, such as `program/old` or a token of the wrong shape, leaves the earlier token as it was.

## Turning it on with 1Password

1. **Install `op` 2.18.0 or later,** the first version with service accounts: the `.zip` from 1Password, checked against its `op.sig`, or a package manager. An older `op` refuses `program/old`.
2. **Make one service account per provider,** in the 1Password web app or with `op service-account create`. Give it `read_items` only, on the vault or vaults kept for agents, and an expiry (`--expires-in`). Any command run through signet can read the token (see below), so an expiry bounds how long a leaked one works. 1Password fixes a service account's vaults and permissions when you make it: to change them, make a new service account, then run `setup` again with its token.
3. **Add `signet` to `tools`,** then apply the install.
4. **Run setup yourself, in your own terminal,** as for Proton Pass, naming the manager: `node ~/.pact/tools/signet.mjs setup --provider claude --manager 1password` (or set `password-manager` to `1password` and leave `--manager` out), with `--program <full path>` to name `op` yourself (`op.exe` on Windows). It finds `op` and saves its path the same way, reads the service account's token (it starts `ops_`) with echo off, keeps it in your platform's secret store, and runs `op whoami` with it. There is no login and no session: setup again only replaces the token.
5. **Check it** with `status`, as above.

**Rate limits.** Each `run` and `list` makes one `op whoami` call, and then the reads of `op run` or of the list. Listing one item's fields can count as up to three reads. Those count against the service account's hourly read limit and your account-wide daily one, which your other service accounts share. A session that loops can use them up. A throttled call looks like any failed `whoami`, so it refuses `login`. `op service-account ratelimit`, run by you, shows what is left.

## After an update

Update `pass-cli` or `op` as you like: each call runs whatever program is at the path setup saved, so an update that keeps the path needs no setup. signet doesn't check that it is the program setup saw, so a swapped one gets the token with no warning. It never searches `PATH` for another one, where a project's own copy could be found.

| Installed with | The path setup saves | After an update |
| --- | --- | --- |
| Proton's install script, macOS and Linux | `~/.local/bin/pass-cli`, or `/usr/local/bin/pass-cli` | The same |
| Proton's install script, Windows | `%LOCALAPPDATA%\Programs\ProtonPass\pass-cli.exe` | The same |
| Homebrew, either manager | The link in `$(brew --prefix)/bin` | The same: Homebrew points the link at the new version |
| 1Password's `.pkg` or `.zip` | Where you put it: `/usr/local/bin/op`, or your own folder on Windows | The same, if you put the new one there |
| `winget`, for `op` | The link in `%LOCALAPPDATA%\Microsoft\WinGet\Links`, or the package's folder where Windows can't make the link | The same |
| Scoop, for `op` | `op.exe` in the app's `current` folder | The same, unless you set Scoop's `NO_JUNCTION` |
| `apt`, `dnf` or `apk`, for `op` | The package's own path | The same |

Three of these are inferred, since no page of theirs says so outright: that `pass-cli update` writes to the same file, that Homebrew's link keeps its path, and that `apt`, `dnf` and `apk` do.

With a version manager such as mise, point `--program` at the real program, not at the manager's shim. A shim picks the program at each call and may take one from `PATH`, a project's own copy included, which would then get the token. Each version sits in a folder of its own, so run setup once more when a new version lands in a new folder.

When nothing is at the saved path, signet refuses `pass-cli/moved`. Run setup again for one provider, with `--manager` naming its manager and `--program` naming the program where it is now, or the installer's link from the table. Setup asks for that provider's token again. Every provider on that manager then uses the new path.

## Using it

- `run --provider <p> --reason "<text>" --secret NAME=<reference> [--secret ...] -- <command> [args...]` runs one command with each named secret in its environment. A command name with no folder is found on `PATH`, passing over `PATH` folders inside the working folder unless that is your home folder or a drive's root, and runs with no shell: name the shell to run a shell line (`sh -c ...`, `pwsh -NoProfile -Command ...`).
- `list --provider <p> --reason "<text>" [--vault <name> [--item <name>]]` prints vault names, one vault's item titles with their ids, or one item's field names. A name with a control or format character is printed with `?` in its place.
- **An item's field names** are printed as a reference takes them, never with a value. One function reads the item and hands back only the names; if the manager fails or its answer isn't the shape signet expects, it prints none. `--item` takes what a reference's item part takes.
  - With Proton Pass, a field in a section is `<section>.<field>`. A login's `username`, `email`, `password` and `totp`, and an item's `note`, are listed when they are filled in. A vault whose policy hides its contents refuses `list`.
  - With 1Password, a field in a section is `<section>/<field>`. A part with other characters than a reference takes is given by its ID, with the names after it in brackets: `<field ID>  [<name>]`.
  - Attached files, the built-in fields of cards, identities, Wi-Fi and SSH items, and the details added to an identity outside a section are not listed.
  - Two fields with one name print as the same line, and a reference can't tell them apart: rename one.
  - An invisible character in a field's name is printed as `?`.
  - A secret typed as a field's name is printed, because it is a name.
- `status`, `forget` and `help` print no value. No mode prints a value or a token, for you or a session: to read one, use your own login.

**Exit status.** `run` exits with the command's own status. signet's own refusals exit 125, with a `signet:` line and a `NEXT:` line on standard error. A command can exit 125 too, so the `signet:` line is the mark. The other modes exit 2 for a bad option, mode or provider name, and 1 for any other refusal.

**What it won't run.** `pass-cli` and `op` refuse as the command. On Windows a `.cmd` or `.bat` refuses `command/shell`: name the shell.

**What the command doesn't get.** signet strips these from the command's environment, in any letter case:

- your shell's proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`), `SSL_CERT_FILE`, `SSL_CERT_DIR` and `SSLKEYLOGFILE`. signet has no proxy option;
- `PASS_LOG_LEVEL`, `RUST_LOG`, `RUST_BACKTRACE`, `GODEBUG`, `GOTRACEBACK` and `NODE_DEBUG`;
- every `PROTON_PASS_*` and `OP_*` variable. signet then sets two of its own ([below](#what-a-session-can-and-cant-do)).

Your `NODE_OPTIONS` is kept from the manager and signet's helper, and given back to the command.

A reference takes the scheme of the provider's manager; the other scheme refuses `secret`. Either scheme, in any letter case, refuses anywhere but in `--secret`: in the reason, in a word of the command, and in any variable of your shell.

- **Proton Pass:** `pass://<vault>/<item>/<field>`. A part may hold any character but `/` and a control or format character, may not start with `-`, and may not be empty or only spaces.
- **1Password:** `op://<vault>/<item>/[<section>/]<field>`. A part holds only letters, digits, spaces, `.`, `_` and `-`, and may not start with `-` or be only spaces. **A name with any other character needs an ID:** give that vault, item, section or field by its ID instead. `list` prints each item's ID, and `list --item` a field's when it needs one.

Every use needs a reason, in the session's own words: `<issue or session>: <what for>`. It holds no secret, reference or outside text. With Proton Pass it goes to Proton Pass. 1Password records no reason, so with 1Password it stays in signet's use log on this machine.

**Masking has limits.** The manager's `run` masks each value in the command's output; 1Password calls its masking best effort. It can't mask a value that is encoded, sliced, written to a file, put on the command's own arguments, sent over a network, or too short to match. A secret's name can't start `PROTON_PASS_`, `OP_`, `NODE_`, `LD_`, `DYLD_`, `OPENSSL_`, `LC_` or `XDG_`, or be one signet sets or strips, since those would steer the manager or signet's own helper process. Let the program read the secret from its environment and use it itself. Never copy the value into another command's arguments, a file, or a request you write.

## What a session can and can't do

signet keeps a session from seeing a value by mistake, and from asking you to paste one. It doesn't stop a steered session: once signet is on, a session that follows planted text can put any secret its grants reach, across the managers you set up, into a command it writes, and send it anywhere. The threat model says so under `Text steers a session`.

**With 1Password, a command can read the token.** `op` reads the service account's token from its environment on every call, so the token sits in the environment of each `op` call signet makes, and of signet's helper process while an `op run` command runs. signet strips every `OP_*` variable from the command's own environment, against accidents. The command still runs as you, so it can read the token from its parent process and print it, and so can any other program running as you. A token used off the machine reads every item its service account can see until you revoke it or it expires. That is why each service account gets read-only access to the agents' vault only, and an expiry.

**The command finds no manager login.** Its `PROTON_PASS_SESSION_DIR` and `OP_CONFIG_DIR` both name an empty folder, so a `pass-cli` or `op` it starts finds neither the agent's session nor yours. The real session folder is still on disk, so this is against accidents.

**`NODE_DEBUG` refuses.** While it is set, every mode but `help` refuses `node-debug`: Node's debug output would print the login's environment, the token included, where no masking reaches. Unset it and run again.

The guard's hook, in each harness, stops direct `pass-cli` and `op` use, and a command that uses the token variables, signet's folders and store items, setup (`signet.mjs setup`, or `signet.mts setup` from a clone) or the installed key store, in `~/.pact/tools/` or in the clone the launcher keeps under `~/.pact`. A command that only mentions one of those names passes: a search for it, a commit message, a pull request's text. The `pass-cli` and `op` rows hold whatever managers your providers use: a row for a manager no provider uses denies a call signet never makes. Those rules are a speed bump: a quoted program name, a nested shell, an editor tool or an unguarded harness goes around them. In Claude Code, deny rules on direct `pass-cli` and `op` calls stay as the fallback when the hook can't run; the names have none, since those rules match text and can't tell a use from a mention. The hook reads a command's program by base name in any letter case, behind wrappers such as `env` or `timeout` and in every segment, which Claude Code's deny rules miss. The names match only as written, so another letter case goes around them.

Avoid logging in to `pass-cli` or `op` as yourself on a machine where agent sessions run: a session could use your login. If you must use `pass-cli`, set `PROTON_PASS_SESSION_DIR` to a folder of your own for that login, so it is not `pass-cli`'s default folder. signet sets its own folder for each provider, so that setting doesn't reach it.

Grant agents no vault other users write to: `list` brings its vault, item and field names into a session, and any of them could be worded as an instruction.

## The records

- **The use log,** `uses.jsonl` in signet's data folder (`~/.local/share/the-pact-signet-data/`, or `%LOCALAPPDATA%\the-pact-signet-data\` on Windows), gets one line per `run` and `list` before anything runs: the time, the mode, the provider, the manager, the reason, for `run` the secret names, their references and the command's name, for `list --vault` the vault's name, and for `list --item` the item's too. Never a value. A session can edit it, and a use that skips signet never reaches it. Prune it when you like.
- **`pass-cli agent monitor`,** in your own Proton Pass account, is the record a session can't edit. It records each `run` and `list --item` as an `ItemRead` of the item, with signet's reason, as it does item views and edits.
- **1Password's own record** of the service account's use, if your plan keeps one, is the only record off the machine. It holds no reason.

## Forgetting and revoking

`forget --provider <p>` clears that provider's state for both managers, whatever the setting.

- **Proton Pass:** it logs out, deletes the session folder, deletes `pass-cli`'s own keyring entry for it on Windows, and deletes the token. On macOS and Linux that `pass-cli` entry stays: its name there is not yet known. With the file store, the key file goes with the session folder, and `forget` says so. It clears this machine only: a backup keeps its copy, and a session still open at Proton ends by itself, in about two hours. Revoking the agent is yours, in Proton Pass.
- **1Password:** it deletes the provider's `op` config folder and the token, and `op`'s saved path, with the hash record an older signet kept, once no provider holds a 1Password token. Revoking the service account is yours, in 1Password.

It goes through every step, says which failed, and a second `forget` clears what the first left. With the file store, a failed `forget` also leaves an entry in the key folder, with no secret in it: the folder then stays until that second `forget`, even if you forget other providers in between. `forget` also clears the provider's token from the Secret Service, where a setup without `--store file` puts it, and says so when the Secret Service doesn't answer. If a temporary key file can't be deleted, `forget` and `setup` name its path: delete it yourself, then run the command again.

**Use `forget`, never delete a provider's folder by hand.** signet finds custom providers by the folders in its data folder and keeps no list. With the folder gone, `status` no longer lists the provider while its token stays in the store, and forgetting the last listed 1Password provider drops the saved `op` path they share. The unlisted provider then refuses until setup runs again.

## A leaked token

Revoke or renew the agent in Proton Pass, or revoke the service account in 1Password, first. Then `forget` for that provider, a custom one as well as a harness's, and `setup` with the new token. If signet's data folder or a backup of it leaked while you used the file store, revoke the agent and make a new one: a renewed token keeps the part that folder holds.

## Moving from a personal wrapper

If you used a wrapper of your own before signet, the wrapper, its skill and the tokens it stored are yours to remove once signet works.

## Turning it off

Run `forget` for each provider, custom ones included (`status` with no `--provider` lists them), take `signet` out of `tools`, and apply the install. Anything `forget` missed stays in the store under `the-pact/signet/`: on Windows in Credential Manager, on macOS in the Keychain, and on Linux `secret-tool clear pact-store the-pact-signet` removes the Secret Service items. The data folder, with `uses.jsonl` and the saved program paths, stays until you delete it. Before you install a pact older than the `password-manager` setting, take the setting out: an older pact refuses it.

## Changing signet

- **Each manager is one row of `BACKENDS`** in `signet.mjs`, and the modes reach it only through that row. Each has its own token target, program path file and folder.
- **linear-app imports nothing from signet.** It keeps its own copy of the reference rules in `MANAGERS`, and [a test](../gates/tests/linear-app.test.mts) holds the two to the same cases.
- **A new manager needs** a row in both, its refusal words, its deny rows in `GUARD_RULES` (`gates/install-core.mts`) and the setting's choice.
- **The ids `pass-cli/missing`, `pass-cli/name`, `pass-cli/here` and `pass-cli/moved`** are 1Password's too. Their printed words name `op`.
