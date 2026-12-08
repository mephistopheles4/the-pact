# `signet`, secrets by reference

`signet` is an opt-in pact tool. It lets a session use a password or API key you keep in your password manager without seeing it. It runs the manager's CLI, Proton Pass's `pass-cli` or 1Password's `op`, as an agent identity of its own for each provider (`claude`, `codex`, `antigravity`, or a name you pick), and puts the secrets a command names into that one command's environment. The design is [spec 0026](spec/0026-signet.md), [spec 0034](spec/0034-signet-1password.md) for 1Password, and [spec 0035](spec/0035-signet-providers.md) for custom providers and a manager per provider.

**What leaves the machine.** signet fetches secrets from your password manager.
- With Proton Pass, each use's reason, and which items it used, go there with it. `pass-cli`'s own telemetry is not documented.
- With 1Password, each provider's service-account token goes to 1Password on every `op` call, with the items each `run` reads and the device and client details `op` sends. The reason stays on this machine. `op`'s own telemetry is not documented.

Each provider has an identity in your own account. What a session sees goes to its model provider (Anthropic, OpenAI or Google) with the rest of the session: the references it names, the vault and item names `list` prints, and any value that gets past masking. So turning it on is never an easy ask: you turn it on yourself.

The commands here are for a POSIX shell. In PowerShell, write the script's path in quotes from `$HOME`: `node "$HOME/.pact/tools/signet.mjs" help`.

## Providers and their managers

A provider is the name signet keeps an agent identity under: a harness's name (`claude`, `codex`, `antigravity`), or one you pick, such as `test-1p`. A name you pick is 1 to 32 lower-case letters, digits and dashes, starts with a letter and doesn't end with a dash. `pass-cli`, `op` and the Windows device names (`con`, `prn`, `aux`, `nul`, `com1` to `com9`, `lpt1` to `lpt9`) are reserved. Any other name refuses `provider`.

Each provider uses Proton Pass or 1Password, and keeps the manager it was set up with until you `forget` it. Two providers on different managers run side by side. `setup --manager proton-pass` or `setup --manager 1password` picks a provider's manager. With no `--manager`, setup uses the `password-manager` setting in `~/.pact/config.json`'s `settings`: `proton-pass`, the default, or `1password`. The setting is setup's default and nothing more. `run`, `list` and `status` take the provider's manager from the store, from whichever manager's token the provider holds. A project file that sets the setting is refused, and the builder's Settings shows it under signet.

Each manager has its own token for each provider, its own store items and its own pin, so one manager's token never goes to the other's program. A provider holds one manager's token at a time: while it holds the other's, `setup` refuses `manager/other`. To move a provider to the other manager, run `forget` for it, then `setup` with the new `--manager`. `status --provider <p>` prints `manager: <id>` first, or `manager: none` when the provider holds no token. `status` with no `--provider` prints one line per provider that may hold a token, custom ones included.

Every provider you set up joins what any session can reach: a session can name any provider. So give a custom provider's agent or service account a test-only vault and an expiry, and once its use is done, `forget` it and revoke the agent or service account.

## Turning it on with Proton Pass

1. **Make the agent identity** for one provider in your own Proton Pass account: `pass-cli agent create <name> --expiration <period> --vault <vault>`, or in the app. Grant it only the vaults or items it needs, as `viewer`, and never a vault one provider's model must not see. Any session can name any provider, so what a session can reach is every provider's grant together. Make one provider's now, and each of the others when you first use it.
2. **Add `signet` to `tools`** in `~/.pact/config.json` (or tick it in Scriptorium), then apply the install. It installs `~/.pact/tools/signet.mjs` and the key store beside it. The agent-identity switch doesn't turn it on.
3. **Run setup yourself, in your own terminal,** never through a session: `node ~/.pact/tools/signet.mjs setup --provider claude`. It finds `pass-cli` on `PATH`, passing over any `PATH` folder inside the folder you run it from, unless you run it from your home folder or a drive's root. Run from there, the path it prints is your check. To name it yourself, pass `--program <full path>` (`--pass-cli` still works with Proton Pass); on Windows, give the drive and point it at `pass-cli.exe`. It prints the path and version it found before it asks for the token: if that is not the `pass-cli` you installed, press Ctrl+C. Then it pins the path and its SHA-256, reads the access token with echo off, keeps it in your platform's secret store and logs in once. On Linux with no Secret Service, add `--store file` to keep the token in `~/.local/share/the-pact-signet/`. That folder holds the token in clear text, readable by you alone, so any program running as you can read it, and so can your backups. Use it only where your home is on a local disk, not a network or synced folder or a Windows drive under `/mnt/`, and never with `HOME` inside a repository.
4. **Check it:** `node ~/.pact/tools/signet.mjs status --provider claude`. Make sure the `pass-cli` path it pinned is the one you installed.

A `pass-cli` upgrade changes its SHA-256, so run setup again after one. If signet says `pass-cli` changed and you didn't upgrade it, something may have swapped it: reinstall it from Proton before you run setup. An OS keyring that doesn't answer (headless Linux, WSL without one) makes the login fail; signet has no fallback that keeps the session key beside the session.

## Turning it on with 1Password

1. **Install `op` 2.18.0 or later,** the first version with service accounts: the `.zip` from 1Password, checked against its `op.sig`, or a package manager. An older `op` refuses `program/old`.
2. **Make one service account per provider,** in the 1Password web app or with `op service-account create`. Give it `read_items` only, on the vault or vaults kept for agents, and an expiry (`--expires-in`). Any command run through signet can read the token (see below), so an expiry bounds how long a leaked one works. 1Password fixes a service account's vaults and permissions when you make it: to change them, make a new service account, then run `setup` again with its token.
3. **Add `signet` to `tools`,** then apply the install.
4. **Run setup yourself, in your own terminal,** as for Proton Pass, naming the manager: `node ~/.pact/tools/signet.mjs setup --provider claude --manager 1password` (or set `password-manager` to `1password` and leave `--manager` out), with `--program <full path>` to name `op` yourself (`op.exe` on Windows). It finds and pins `op` the same way, reads the service account's token (it starts `ops_`) with echo off, keeps it in your platform's secret store, and runs `op whoami` with it. There is no login and no session: setup again only replaces the token.
5. **Check it** with `status`, as above.

An `op` upgrade changes its SHA-256 as `pass-cli`'s does: run setup again after one, and reinstall it from 1Password first if you didn't upgrade it. signet checks the pin before every `op` call that gets the token.

**Rate limits.** Each `run` and `list` makes one `op whoami` call and the reads of `op run`. Those count against the service account's hourly read limit and your account-wide daily one, which your other service accounts share. A session that loops can use them up. A throttled call looks like any failed `whoami`, so it refuses `login`. `op service-account ratelimit`, run by you, shows what is left.

## Using it

- `run --provider <p> --reason "<text>" --secret NAME=<reference> [--secret ...] -- <command> [args...]` runs one command with each named secret in its environment. A command name with no folder is found on `PATH`, passing over `PATH` folders inside the working folder, and runs with no shell: name the shell to run a shell line (`sh -c ...`, `pwsh -NoProfile -Command ...`).
- `list --provider <p> --reason "<text>" [--vault <name>]` prints vault names, or one vault's item titles with their ids. A name with a control or format character is printed with `?` in its place.
- `status`, `forget` and `help` print no value.

A reference takes the scheme of the provider's manager; the other scheme refuses `secret`.
- **Proton Pass:** `pass://<vault>/<item>/<field>`. A part may hold any character but `/` and a control or format character, may not start with `-`, and may not be empty or only spaces.
- **1Password:** `op://<vault>/<item>/[<section>/]<field>`. A part holds only letters, digits, spaces, `.`, `_` and `-`, and may not start with `-` or be only spaces. **A name with any other character needs an ID:** give that vault, item, section or field by its ID instead. `list` prints each item's ID.

Every use needs a reason, in the session's own words: `<issue or session>: <what for>`. It holds no secret, reference or outside text. With Proton Pass it goes to Proton Pass. 1Password records no reason, so with 1Password it stays in signet's use log on this machine.

**Masking has limits.** The manager's `run` masks each value in the command's output; 1Password calls its masking best effort. It can't mask a value that is encoded, sliced, written to a file, put on the command's own arguments, sent over a network, or too short to match. A secret's name can't start `PROTON_PASS_`, `OP_`, `NODE_`, `LD_`, `DYLD_`, `OPENSSL_`, `LC_` or `XDG_`, or be one signet sets or strips, since those would steer the manager or signet's own helper process. Let the program read the secret from its environment and use it itself. Never copy the value into another command's arguments, a file, or a request you write.

## What a session can and can't do

signet keeps a session from seeing a value by mistake, and from asking you to paste one. It doesn't stop a steered session: once signet is on, a session that follows planted text can put any secret its grants reach, across the managers you set up, into a command it writes, and send it anywhere. The threat model says so under `Text steers a session`.

**With 1Password, a command can read the token.** `op` reads the service account's token from its environment on every call, so the token sits in the environment of each `op` call signet makes, and of signet's helper process while an `op run` command runs. signet strips every `OP_*` variable from the command's own environment, against accidents. The command still runs as you, so it can read the token from its parent process and print it, and so can any other program running as you. A token used off the machine reads every item its service account can see until you revoke it or it expires. That is why each service account gets read-only access to the agents' vault only, and an expiry.

The guard (in Codex and Antigravity) and Claude Code's deny rules stop direct `pass-cli` and `op` use, the token variables, signet's folders and store items, `signet.mjs setup` and the installed key store. The `pass-cli` and `op` rows hold whatever managers your providers use: a row for a manager no provider uses denies a call signet never makes. Those rules are a speed bump: a quoted program name, a nested shell, an editor tool or an unguarded harness goes around them. In Claude Code the guard hook checks signet's rules as well, and its deny rules stay as the fallback when the hook can't run. The hook reads a command's program by base name in any letter case, behind wrappers such as `env` or `timeout` and in every segment, which Claude Code's text-matching deny rules miss. Its text rows (the token variables, signet's folders and store items, `signet.mjs setup` and the key store) match only as written, so another letter case in those goes around both.

Avoid logging in to `pass-cli` or `op` as yourself on a machine where agent sessions run: a session could use your login. If you must use `pass-cli`, set `PROTON_PASS_SESSION_DIR` to a folder of your own for that login, so it is not `pass-cli`'s default folder. signet sets its own folder for each provider, so that setting doesn't reach it.

Grant agents no vault other users write to: `list` brings those names into a session.

## The records

- **The use log,** `uses.jsonl` in signet's data folder (`~/.local/share/the-pact-signet-data/`, or `%LOCALAPPDATA%\the-pact-signet-data\` on Windows), gets one line per `run` and `list` before anything runs: the time, the provider, the manager, the reason, and for `run` the secret names, their references and the command's name. Never a value. A session can edit it, and a use that skips signet never reaches it. Prune it when you like.
- **`pass-cli agent monitor`,** in your own Proton Pass account, is the record a session can't edit. It records each `run` as an `ItemRead` of the item, with signet's reason (C12), as it does item views and edits.
- **1Password's own record** of the service account's use, if your plan keeps one, is the only record off the machine. It holds no reason.

## Forgetting and revoking

`forget --provider <p>` clears that provider's state for both managers, whatever the setting.
- **Proton Pass:** it logs out, deletes the session folder, deletes `pass-cli`'s own keyring entry for it on Windows, and deletes the token. On macOS and Linux that `pass-cli` entry stays: its name there is not yet known. Revoking the agent is yours, in Proton Pass.
- **1Password:** it deletes the provider's `op` config folder and the token, and the `op` pin once no provider holds a 1Password token. Revoking the service account is yours, in 1Password.

It goes through every step, says which failed, and a second `forget` clears what the first left.

## A leaked token

Revoke or renew the agent in Proton Pass, or revoke the service account in 1Password, first. Then `forget` for that provider, a custom one as well as a harness's, and `setup` with the new token.

## Moving from a personal wrapper

If you used a wrapper of your own before signet, the wrapper, its skill and the tokens it stored are yours to remove once signet works.

## Turning it off

Run `forget` for each provider, custom ones included (`status` with no `--provider` lists them), take `signet` out of `tools`, and apply the install. Anything `forget` missed stays in the store under `the-pact/signet/`: on Windows in Credential Manager, on macOS in the Keychain, and on Linux `secret-tool clear pact-store the-pact-signet` removes the Secret Service items. The data folder, with `uses.jsonl` and the pins, stays until you delete it. Before you install a pact older than the `password-manager` setting, take the setting out: an older pact refuses it.
