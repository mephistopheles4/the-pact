# `signet`, secrets by reference

`signet` is an opt-in pact tool. It lets a session use a password or API key you keep in Proton Pass without seeing it. It runs Proton Pass's CLI, `pass-cli`, as an agent identity of its own for each provider (`claude`, `codex`, `antigravity`), and puts the secrets a command names into that one command's environment. The design is [spec 0026](spec/0026-signet.md).

**What leaves the machine.** signet fetches secrets from Proton Pass, and each use's reason, and which items it used, go there with it. `pass-cli`'s own telemetry is not documented. Each provider has an identity in your Proton Pass account. What a session sees goes to its model provider (Anthropic, OpenAI or Google) with the rest of the session: the `pass://` references it names, the vault and item names `list` prints, and any value that gets past masking. So turning it on is never an easy ask: you turn it on yourself.

The commands here are for a POSIX shell. In PowerShell, write the script's path in quotes from `$HOME`: `node "$HOME/.pact/tools/signet.mjs" help`.

## Turning it on

1. **Make the agent identity** for one provider in your own Proton Pass account: `pass-cli agent create <name> --expiration <period> --vault <vault>`, or in the app. Grant it only the vaults or items it needs, as `viewer`, and never a vault one provider's model must not see. Any session can name any provider, so what a session can reach is every provider's grant together. Make one provider's now, and each of the others when you first use it.
2. **Add `signet` to `tools`** in `~/.pact/config.json` (or tick it in Scriptorium), then apply the install. It installs `~/.pact/tools/signet.mjs` and the key store beside it. The agent-identity switch doesn't turn it on.
3. **Run setup yourself, in your own terminal,** never through a session: `node ~/.pact/tools/signet.mjs setup --provider claude`. It finds `pass-cli` on `PATH`, passing over any `PATH` folder inside the folder you run it from, unless you run it from your home folder or a drive's root. Run from there, the path it prints is your check. To name it yourself, pass `--pass-cli <full path>`; on Windows, give the drive and point it at `pass-cli.exe`. It prints the path and version it found before it asks for the token: if that is not the `pass-cli` you installed, press Ctrl+C. Then it pins the path and its SHA-256, reads the access token with echo off, keeps it in your platform's secret store and logs in once. On Linux with no Secret Service, add `--store file` to keep the token in `~/.local/share/the-pact-signet/`. That folder holds the token in clear text, readable by you alone, so any program running as you can read it, and so can your backups. Use it only where your home is on a local disk, not a network or synced folder or a Windows drive under `/mnt/`, and never with `HOME` inside a repository.
4. **Check it:** `node ~/.pact/tools/signet.mjs status --provider claude`. Make sure the `pass-cli` path it pinned is the one you installed.

A `pass-cli` upgrade changes its SHA-256, so run setup again after one. If signet says `pass-cli` changed and you didn't upgrade it, something may have swapped it: reinstall it from Proton before you run setup. An OS keyring that doesn't answer (headless Linux, WSL without one) makes the login fail; signet has no fallback that keeps the session key beside the session.

## Using it

- `run --provider <p> --reason "<text>" --secret NAME=pass://<vault>/<item>/<field> [--secret ...] -- <command> [args...]` runs one command with each named secret in its environment. A command name with no folder is found on `PATH`, passing over `PATH` folders inside the working folder, and runs with no shell: name the shell to run a shell line (`sh -c ...`, `pwsh -NoProfile -Command ...`).
- `list --provider <p> --reason "<text>" [--vault <name>]` prints vault names, or one vault's item titles with their ids. A name with a control or format character is printed with `?` in its place.
- `status`, `forget` and `help` print no value. `forget` logs out, deletes the session folder, deletes `pass-cli`'s own keyring entry for it on Windows, and deletes the token; revoking the agent is yours, in Proton Pass. On macOS and Linux that `pass-cli` entry stays: its name there is not yet known.

Every use needs a reason, in the session's own words: `<issue or session>: <what for>`. It goes to Proton Pass, so it holds no secret, reference or outside text.

**Masking has limits.** `pass-cli` masks each value in the command's output. It can't mask a value that is encoded, sliced, written to a file, put on the command's own arguments, sent over a network, or too short to match. A secret's name can't start `PROTON_PASS_`, `NODE_`, `LD_`, `DYLD_` or `OPENSSL_`, since those would set up signet's own helper process. Let the program read the secret from its environment and use it itself. Never copy the value into another command's arguments, a file, or a request you write.

## What a session can and can't do

signet keeps a session from seeing a value by mistake, and from asking you to paste one. It doesn't stop a steered session: once signet is on, a session that follows planted text can put any secret its grants reach into a command it writes, and send it anywhere. The threat model says so under `Text steers a session`.

The guard (in Codex and Antigravity) and Claude Code's deny rules stop direct `pass-cli` use, the token variable, signet's folders and store items, `signet.mjs setup` and the installed key store. Those rules are a speed bump: a quoted program name, a nested shell, an editor tool or an unguarded harness goes around them. In Claude Code the guard hook checks signet's rules as well, and its deny rules stay as the fallback when the hook can't run. The hook reads a command's program by base name in any letter case, behind wrappers such as `env` or `timeout` and in every segment, which Claude Code's text-matching deny rules miss. Its text rows (the token variable, signet's folders and store items, `signet.mjs setup` and the key store) match only as written, so another letter case in those goes around both.

Avoid logging in to `pass-cli` as yourself on a machine where agent sessions run: a session could use your login. If you must, set `PROTON_PASS_SESSION_DIR` to a folder of your own for that login, so it is not `pass-cli`'s default folder. signet sets its own folder for each provider, so that setting doesn't reach it.

Grant agents no vault other Proton users write to: `list` brings those names into a session.

## The records

- **The use log,** `uses.jsonl` in signet's data folder (`~/.local/share/the-pact-signet-data/`, or `%LOCALAPPDATA%\the-pact-signet-data\` on Windows), gets one line per `run` and `list` before anything runs: the time, the provider, the reason, and for `run` the secret names, their references and the command's name. Never a value. A session can edit it, and a use that skips signet never reaches it. Prune it when you like.
- **`pass-cli agent monitor`,** in your own account, is the record a session can't edit. It records each `run` as an `ItemRead` of the item, with signet's reason (C12), as it does item views and edits.

## A leaked token

Revoke or renew the agent in Proton Pass first. Then `forget` for that provider, and `setup` with the new token.

## Moving from a personal wrapper

If you used a wrapper of your own before signet, the wrapper, its skill and the tokens it stored are yours to remove once signet works.

## Turning it off

Run `forget` for each provider, take `signet` out of `tools`, and apply the install. Anything `forget` missed stays in the store under `the-pact/signet/`: on Windows in Credential Manager, on macOS in the Keychain, and on Linux `secret-tool clear pact-store the-pact-signet` removes the Secret Service items. The data folder, with `uses.jsonl` and the pin, stays until you delete it.
