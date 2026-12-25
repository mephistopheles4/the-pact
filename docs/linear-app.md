# `linear-app`, each provider on Linear as its own app

`linear-app` is an opt-in pact tool. It connects each provider's harness (`claude`, `codex`, `antigravity`) to Linear as that provider's own Linear app. Comments and issues a session writes through its harness's Linear connector then show that app as their author. The tool's job is the connection and the identity. What a session reads or writes on Linear is the harness's business.

It keeps each provider's Linear token in the platform's secret store, the same stores signet uses. It mints the token from a Linear OAuth client (`client_credentials`), whose id and secret stay in the provider's password manager (Proton Pass or 1Password, whichever signet set that provider up with) and are read through signet. It needs signet. [ADR 0206](adr/0206-each-provider-writes-to-linear-as-its-own-app.md) has the reasons.

**What leaves the machine.** Each mint sends a provider's client id and secret to Linear's token endpoint. It reads them through signet. With Proton Pass, signet sends the mint's reason and the two items' references to Proton Pass. With 1Password, signet sends the provider's service-account token to 1Password and reads the two items, and the reason stays on the machine. A mint that replaces a token, a mint that is refused, and `forget` send the token in question to Linear's revoke endpoint. Every connector call sends that provider's token to Linear's MCP endpoint.

The commands here are for a POSIX shell. In PowerShell, write the script's path in quotes from `$HOME`: `node "$HOME/.pact/tools/linear-app.mjs" help`.

<!-- toc -->

- [Turning it on](#turning-it-on)
- [How the connector gets its token](#how-the-connector-gets-its-token)
- [Switching managers](#switching-managers)
- [Where things are kept](#where-things-are-kept)
- [What a session can and can't do](#what-a-session-can-and-cant-do)
- [A leaked token or secret](#a-leaked-token-or-secret)
- [Moving over from your own scripts](#moving-over-from-your-own-scripts)
- [Rolling back](#rolling-back)
- [Turning it off](#turning-it-off)

<!-- /toc -->

## Turning it on

1. **Set signet up** for each provider you use (see [signet](signet.md)).
2. **Add `linear-app` to `tools`** in `~/.pact/config.json` (or tick it in Scriptorium), with `signet`, then apply the install. The dry run warns when `linear-app` is on and `signet` isn't.
3. **Run the guide** and follow it, one provider at a time: `node ~/.pact/tools/linear-app.mjs guide --provider claude`. Run it again after each step: it shows what is done and the next step. It says:
   - how to make the provider's Linear OAuth app: its name, client credentials on, and the scopes the mint asks for;
   - where to save the client id and secret in your password manager: an item titled `linear-app-<p>` (`<p>` is `claude`, `codex` or `antigravity`), with fields `Client ID` and `Client Secret`. Any item and field names work as long as the setup command names them; `--item <title>` points the guide at another item;
   - the field names of the item it found, through signet's `list`, and the setup command with its references. With several vaults, give `--vault <name>`.

   The guide fills in a field whose name reads as client id or client secret in any case, spacing or punctuation (`client_id`, `Client ID`), when only one does and its name can go in the command. Otherwise that reference ends in `/`, and setup refuses it until you add a field's name from the list. A name marked "rename the field" holds a character a shell could act on: rename it, never paste it. If signet can't read the item's field names, the guide says so and prints the command with `Client ID` and `Client Secret`.

   The guide prints no value and runs no setup itself.
4. **Run the setup command the guide printed,** yourself or through a session you ask to. Run it from a new empty folder: setup refuses a folder that holds the Node it runs on.
   `node ~/.pact/tools/linear-app.mjs setup --provider claude --name <server name> --client-id "pass://<vault>/<item>/Client ID" --client-secret "pass://<vault>/<item>/Client Secret"`.
   Each reference is in the scheme of the provider's manager, the one `signet.mjs status --provider <p>` names: `pass://<vault>/<item>/<field>` for Proton Pass, or `op://<vault>/<item>/[<section>/]<field>` for 1Password, where an item whose title has characters other than letters, digits, spaces, dots, underscores and dashes is named by its ID, as the guide does. signet's `list` prints no vault IDs, so a vault with such a name needs renaming, or its ID from 1Password written in yourself. The guide prints the setup command only for a vault and item named with letters, digits, spaces and `. _ - ( ) , : ' + @ #`, since a shell expands or ends a quoted string on other characters (`$`, a backtick, a backslash, `!`, PowerShell's curly quotes): rename it, or write the command yourself with the reference quoted for your shell.
   It mints a token, stores it, and writes the provider's server entry under `--name`:
   - for Claude Code, through `claude mcp`;
   - for Codex, through `codex mcp`;
   - for Antigravity, in its `mcp_config.json`.

   It never replaces an entry that isn't linear-app's without `--replace`, and refuses in a cloud session. An entry is linear-app's when it runs the installed `linear-app.mjs` in the right mode for that provider. Any Node counts, so a Node upgrade keeps it. With `--replace`, setup prints the old entry's key names and its command's base name only.

   On Windows it runs the harness's `.exe` from any absolute PATH entry first, else npm's `.cmd`, by its absolute path through cmd.exe. It searches only PATH's absolute entries.
5. **Check it:** `node ~/.pact/tools/linear-app.mjs status`. It shows each provider's token, when it expires and its entry, with no value. Then reconnect the harness's Linear connector.

A token lasts 30 days. With 3 days or less left, the next connect replaces it and revokes the old one, with no step of yours. `mint --provider <p>` replaces it by hand.

If the old token can't be revoked, it works until it expires, which is 3 days or less after a background renewal. `status`, and the next `mint` you run, say so until then. Another mint doesn't cancel it: rotate the client secret in Linear, save the new one in your password manager, then run `mint --provider <p>`. If you rotated the secret just before the mint that failed to revoke, the old token is already dead: ignore the warning, and don't rotate again.

The same warning covers an old token left when another mint took the lock, one a mint replaced in the store before its save failed, and a new token a mint refused and couldn't revoke. A refused token was made with the secret in use, so rotating before that mint doesn't cancel it: its warning is over only once you rotate after it. There is one warning per provider, with the latest day and the latest expiry. A mint that refuses `store/slow`, or is stopped for running too long, leaves no warning, though a token may be left working. A refused token can come with no usable lifetime. The warning then says so and shows no date, and stays after you rotate the secret: `forget --provider <p>` and a new `setup` clear it.

Every mint asks for five scopes, `read`, `write`, `issues:create`, `comments:create` and `app:assignable`, never `admin`, and no option changes them. `write` is there because a session must set an issue's assignee and state. `app:assignable` is there because Linear lets an app be an issue's delegate only with it. A token with any other scopes, or with under 29 days to live, is revoked and not kept. If that revoke fails, `status` says so, and the way out is the same: rotate the client secret in Linear.

**A token from before `app:assignable`** keeps working, but Linear refuses the app as a delegate. `status` lists each token's scopes. To get the new scope, run `mint --provider <p>` while no session of that provider is using Linear, then reconnect its connector: the old token is revoked.

linear-app reads no `password-manager` setting. `setup` and `guide` ask signet's `status` which manager the provider uses; setup refuses `signet/not-ready` while signet names none. linear-app's providers are the three harnesses: a custom signet provider has no harness to connect.

## How the connector gets its token

- **Claude Code runs `header`,** which refuses unless Claude Code passes Linear's MCP URL and the server name setup recorded. With a valid token it never waits. With 3 days or less left, it starts a mint in the background and serves the stored token. With none, it waits up to 8 seconds for a mint, since Claude Code gives a header helper about 10, then fails with nothing on standard output.
- **Codex and Antigravity run `bridge`,** which sends one request at a time. On a 401 it reads the token from the store again and retries, then mints once (15 seconds) and retries once more, so a rotated secret doesn't leave the connector dead. A 500, 502 or 503 is retried once, and only for `initialize`, the list methods and `ping`. It relays no reply that holds a token.

## Switching managers

A provider keeps its manager until you move it in signet (see [signet](signet.md#providers-and-their-managers)). After you move one, save its client's id and secret in the new manager where that provider's agent grants reach them, then run `linear-app setup` again for that provider, with references in the new scheme. Until then, its mint refuses: signet's `run` refuses references in the other scheme.

## Where things are kept

- **The client id and secret:** in your password manager, read through signet at each mint. `~/.pact/linear-app.json` keeps only their references, each entry in its provider's scheme (`pass://` or `op://`), the server name, and, after a mint left a token working that nothing uses, the day and when that token expires, or `unknown`. `forget` drops the provider's entry with them, and says until when such a token can still work. If a step fails, it keeps that entry, marked, and with `--store file` the key folder: nothing mints with a marked entry, and running `forget` again finishes the job. With `--store file`, `forget` also revokes and clears a token in the Secret Service, where a setup without `--store file` puts it, and says so when the Secret Service doesn't answer. If a temporary key file can't be deleted, `forget`, `setup` and `mint` name its path: delete it yourself, then run the command again.
- **The token:** in Credential Manager on Windows, the Keychain on macOS, or a Secret Service on Linux and WSL. On Windows it is kept with Enterprise persistence, so a roaming profile, AppData folder redirection or the domain's Credential Roaming copies it off the machine; setup and `status` say so in a `NOTE:` line. A token set up before this change moves there on its next write (for linear-app, its next mint). After `setup --store file` on Linux, it is in clear text in `~/.local/share/the-pact-linear-app/`, and in your backups.
- **If a call refuses `store-migrate`:** the key store could not copy a Secret Service item to its new name. The old item is untouched and still read, so keep going; if it repeats, run `status` and tell the owner. If only one provider's saved token stays unreadable, the owner runs `forget`, rotates the client secret if `forget` says to, then runs `setup`.
- **If a call refuses `store/locked`:** the Secret Service's keyring is locked. Unlock it in your desktop session or your own terminal, then run the same command again. A token there stays until then, and `forget` says it did not finish.
- **The mint lock:** `~/.pact/linear-app/<provider>.lease`, a folder `proper-lockfile` makes, taken by every mint so two never revoke each other's token. The holder refreshes it every 30 seconds, and one not refreshed for 120 seconds is taken over; the key store calls under it share one 80-second deadline from the take, so a live minter's lock is never taken. `mint` waits up to 30 seconds for it, then refuses `lock/held`. A mint that finds its lock taken stores nothing, revokes the token it just minted, and refuses `lock/lost`. A key store step past 60 seconds refuses `store/slow`.
- **The entries:**
  - Claude Code's runs `header` as the connector's header helper;
  - Codex's and Antigravity's run `bridge` as the connector.
- **The Antigravity backup:** the first time linear-app changes an existing `mcp_config.json` (in `setup` or `forget`), it copies it to `mcp_config.json.bak-linear-app`. The copy holds whatever the original held, secrets included, and linear-app never writes it again.

## What a session can and can't do

A session may run any of linear-app's modes, `setup` and `mint` included; no guard or deny rule stands in front of them. The tool's help asks a session to run `setup`, `mint` and `forget` only on the owner's word. Who reaches Linear is controlled in Linear: to take an app's access away, remove it there.

What it doesn't stop:

- Any process running as you can read the tokens at rest.
- A token reaches every public team in the workspace.
- Whoever holds a provider's client secret mints tokens as that provider's app until you rotate the secret in Linear. A minted token stays good for up to 30 days, or until the rotation.
- A proxy in the environment (`HTTPS_PROXY` with `NODE_USE_ENV_PROXY`) that holds a certificate authority Node trusts can read the token the bridge and `forget` send. Claude Code sends the token `header` gives it from its own environment, which linear-app doesn't control. The proxy can't read the client secret or the tokens a mint handles: the mint runs through signet, which strips the proxy variables. An extra certificate authority (`NODE_EXTRA_CA_CERTS`) still reaches the mint, so whoever holds it and sits on the network route can read both (PACT-194).
- A harness's own debug or MCP log may hold what `header` printed, the token included. The tool's output and its config never hold a value but `header`'s one line; the tool itself keeps the token only in the store above.

The [threat model](threat-model.md) has the full entries.

## A leaked token or secret

For either: rotate the client secret in Linear, save the new one in its password manager item, then run `node ~/.pact/tools/linear-app.mjs mint --provider <p>`. Rotating the secret cuts off every token minted from it.

## Moving over from your own scripts

In order:

1. Set signet up for each provider if it isn't.
2. Put each Linear client item where the provider agents' grants reach it.
3. **Rotate each app's client secret in Linear,** and save the new one in its password manager item. This cuts off every old token, those your scripts stored included. **Linear is down in every harness from here to step 7,** your own connector included. If step 6 fails, rolling back brings it back.
4. Drop any `LINEAR_*TOKEN` variable from your user environment.
5. Turn the tool on and install.
6. Run `setup` for each provider with the items' references and the same server name, with `--replace` over your existing entry.
7. Check `status`, then reconnect each harness's connector.
8. You may then delete the old stored tokens and scripts.

## Rolling back

1. Run `forget --provider <p>` for each provider, until each exits 0.
2. Take `linear-app` off `tools`, and install.
3. Restore your own entries from your scripts, or from `mcp_config.json.bak-linear-app`.
4. If the client secret moved, rotate it back into your own item.
5. Run your old mint scripts.

## Turning it off

Run `forget --provider <p>` for each provider, until each exits 0. It deletes the token and removes only linear-app's own entry. If the harness's program is gone for good, `forget` can't check its entry: delete that entry and the provider's part of `~/.pact/linear-app.json` by hand, then run `forget` once more. Then take `linear-app` off `tools` and install. Revoking the Linear app is yours, in Linear. `mcp_config.json.bak-linear-app` stays: delete it once you no longer need it, since it may hold other servers' secrets.
