# Sessions reach secrets through signet, by reference

PACT-166, PACT-232 and PACT-242. This gathers the reasons and the rejected options of specs [0026](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0026-signet.md), [0034](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0034-signet-1password.md) and [0035](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0035-signet-providers.md), which the repo no longer holds (PACT-269). How it works today is in [signet](../signet.md).

## Decision

- **An opt-in tool runs the password manager's CLI as an agent identity per provider.** It runs a fixed list of calls, and no mode shows a value, to you or to a session.
- **A provider's manager is the one whose token the store holds.** Any well-formed name can be a provider.
- **With 1Password, a command signet runs can read the service account's token.** The owner accepted this, with an expiry on each service account.

## Why

- A session can't be told from the owner by anything a session can't set, and the owner has their own login. Unattended use is wanted. So the bound is what each identity was granted, and for how long.
- A service account has no login or session, so `op` needs its token on every call. A process running as the owner is already trusted ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)).
- Only the owner's setup puts a token in the store. A session can edit a configuration file.

## What was weighed

**Use**

- **An ask rule on each `run`.** Not taken: it works in Claude Code only and costs the unattended use.
- **On by default with agent identity.** Not taken: an opt-in tool is cheaper to reverse.
- **Passing the manager's own options through.** Not taken: some print a value, and others change the vault.
- **A log-out after each `run`.** Not taken: a login per use, and the command can still use the session while it runs.
- **A hook that withholds values after each tool call.** Not taken: it names no attacker in scope. Look again when a value is seen in a transcript.
- **A guard rule on Node's preload options near `signet.mjs`.** Not taken: a speed bump. Look again when a token is seen used outside signet.

**References**

- **An env file.** Not taken: references go in the run call's environment, so no parser limits a Proton Pass name.
- **One rule for both managers.** Not taken: it would refuse valid Proton Pass names, or pass 1Password names `op` can't resolve. `op://` takes no `$`, since `op` would expand it and the reference used could differ from the one logged.

**The manager's program**

- **Comparing the program with a hash saved at setup.** Not taken: every update changes the hash, and a swap on the machine is the machine's to guard ([ADR 0175](0175-the-machine-is-trusted-and-guards-catch-mistakes.md)). The cost: a swapped program gets the token with no warning.
- **Searching `PATH` at each call.** Not taken: it could find a project's own copy, and nobody sees the path at a `run`. Each call runs what is at the path setup saved.

**Managers and providers**

- **A map of providers in the configuration, or the setting read on every run.** Not taken: a session can edit it, and so switch managers.
- **A list of allowed provider names.** Not taken: it bounds nothing a session can't edit.
- **Binding a session to its provider.** Not taken: a harness is told only by variables a session sets, so it would read as a gate and be a speed bump.
- **Naming each provider's manager in the rules file.** Not taken: the install would have to read the token store, and the text goes stale at the next setup.
- **Finding providers by listing the store.** Not taken: on Linux that decrypts every item.
- **Deny rules for `op` only when a provider uses it.** Not taken: the rules hold whenever signet is on, which is simpler.
- **1Password Connect, its desktop app's sign-in, Bitwarden, and a signature check on `op.exe`.** Not supported. Connect needs a server, and the app asks each time.

## What it costs

A session may pick a 1Password provider, whose use leaves no reason off the machine.
