# 2026-12-07: signet's custom providers, a manager each (`PACT-243`, `PACT-244`)

Spec 0035 lets signet keep an agent identity under a name the owner picks, and lets each provider keep the password manager it was set up with. Proton Pass and 1Password now run side by side. T1 (`PACT-243`, #828) changed signet. This change is T2: linear-app, the rules text, the install's lines and the docs.

- **signet (T1).**
  - A provider is a harness's name or a custom one: 1 to 32 lower-case letters, digits and dashes. `pass-cli`, `op` and the Windows device names are reserved.
  - `run`, `list` and `status` use the manager whose token the provider holds. Both tokens refuse `manager/other`, and none refuses `token/missing`.
  - `setup --manager` picks the manager. The `password-manager` setting is now only setup's default.
  - `status` with no `--provider` lists the providers that may hold a token. signet has one help text.
- **linear-app.** It reads no setting.
  - `setup` and `guide` take the manager from signet's `status`, and setup refuses `signet/not-ready` while signet names none.
  - Entries in either scheme are read. `mint` passes the references to signet's `run`, which refuses the wrong scheme.
  - The `manager` refusal id is gone. `help` is one text, and `forget` names "your password manager".
- **The rules text.** signet's bullet now says to save a new secret in the manager `signet.mjs status --provider <p>` names. It renders the same whatever the setting, and `__PACT_MANAGER__` is gone.
- **The dry run.** signet's and linear-app's WARN lines are one text each, naming both managers, whatever the setting.
- **The threat model.** signet's reach covers every provider set up, custom ones included. What leaves the machine, secrets by reference and 1Password's token in the environment are now per provider set up with that manager.
- **Docs.** `signet.md` ("Providers and their managers"), `linear-app.md`, `install.md`, `reference.md`, `rule-reasons.md` and `CONTEXT.md` (the term **Provider**).

## Record

- Issues: `PACT-243` and `PACT-244`, sub-issues of `PACT-242`. The plan, the spec's lens rounds and each ticket's Test rounds are comments on them.
- Install T1 and T2 together.
- The owner's live check, C7, runs after the stack installs, and its result goes on `PACT-232`.
