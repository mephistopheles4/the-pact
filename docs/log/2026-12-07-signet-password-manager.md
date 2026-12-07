# 2026-12-07: the password-manager setting (`PACT-237`)

signet can now reach 1Password as well as Proton Pass (spec 0034). T1 and T2 built the two backend rows. This change is T3: the setting that picks a row, and everything that has to name the manager.

- **The setting.** `password-manager` takes `proton-pass` or `1password`.
  - Unset, it reads as `proton-pass`, and the render is byte for byte what it was.
  - Any other value refuses with `config-value`.
  - It belongs to the machine: a project file that sets it refuses with `project-direction`.
  - The renderer prints `VALUE password-manager <choice>`, and the install reads it back.
- **The rules text.** signet's part in the rules file names the chosen manager, for example "ask me to save it in 1Password ... by its 1Password reference". Nothing else in the rules text changes.
- **The dry run.** With `1password` set, signet's and linear-app's WARN lines say what 1Password changes:
  - the service-account token goes to each `op` call, where a command run through signet can read it;
  - each use's reason stays in signet's local log.
- **The guard.** With signet on, the guard and Claude Code's deny rules also stop `op`, `op.exe` and `OP_SERVICE_ACCOUNT_TOKEN`, whichever manager is picked. Each rule is the same speed bump against the same mistakes as the `pass-cli` rules.
- **linear-app.** It reads the setting once per run.
  - A setting that is neither manager refuses with the new id `manager`, which names its fix.
  - References and their checks follow the manager, and they match signet's own rules.
  - An entry saved in the other manager's scheme reads as no entry.
  - `guide`, `help`, the refusal words and the readiness check name the configured manager. With 1Password, `guide` names an item by its ID when its title holds characters `op://` can't.
- **Scriptorium.** Settings gains a "Password manager" choice. It saves nothing at the default.
- **Docs.** These now cover both managers: the threat model (1Password as an excluded provider, what leaves the machine, the token in the environment, keys at rest), `signet.md`, `linear-app.md`, `install.md`, `reference.md` and `rule-reasons.md`.

## Record

- Issue: `PACT-237`, a sub-issue of `PACT-232`. The plan and the lens reports are comments on it.
- Follow-up: `PACT-239` holds F19 and F20, the only follow-up issue the spec files.
- The owner's live check, C11, runs on this change's head before it leaves draft.
