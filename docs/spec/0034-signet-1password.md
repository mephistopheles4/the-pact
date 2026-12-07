# Spec: signet with 1Password, behind a password-manager backend

Status: draft 3, after Design rounds 1 and 2 (the spec pair and the security
pair; round 2 declared final), with their fixes folded in. PACT-232. A delta on
[0026](0026-signet.md) (signet) and [0033](0033-linear-app-identity.md)
(linear-app): signet keeps its modes, refusals and guard. What reaches the
password manager moves behind a backend, with Proton Pass the first backend
and 1Password the second. The spec counts once it is on `main`.

- **Business driver:** the owner's ask, as the lead relayed it on the issue:
  "we can start 1pass ticket". 0026 S15 left other managers until the owner
  asked. Where nothing else decides, take the option that is cheaper to
  reverse.
- **Route:** sensitive (auth). signet logs each provider's agent identity into
  the password manager with a stored token and hands credentials to commands:
  direct work on that surface. Crypto doesn't match, since signet does no
  cryptography itself. The lead picked Thorough, with the security pair on this
  spec and on each diff (d781). The owner hasn't confirmed it (S11.1).
- **Decisions behind this spec.** Grilling rounds 1 and 2 (Q1 to Q11) went
  through the lead, who took each recommendation as its own pick, flagged as
  the owner's call (d781, d784). Each one is cited where it lands.
- **Trade-off: one manager per install against both at once.** If each
  reference were routed by its scheme (`pass://` or `op://`), an owner could
  keep both, at twice the reach and twice the guard surface. One setting picks
  one manager, and the rule text, the install's lines and linear-app follow it
  (Q3). The cheaper-to-reverse side decides it: a second manager can be added
  later without undoing anything here.
- **Trade-off: the 1Password token on every call against one login.**
  1Password's service accounts have no login and no session (S4.1). `op` reads
  the token from its environment on every call, so signet hands the token to
  every `op` call it makes, `op run` included, for as long as the command runs.
  It also sits in the starting environment of signet's shim, the command's
  parent. The shim strips every `OP_*` variable from the environment it
  builds for the command (S4.6). That keeps the token out of the command's
  own environment, against accidents. It does not stop the command from reading
  the token out of its parent's environment, in one line, and printing it.
  Any other process running as the owner can do the same. The token then works
  off the machine until the owner revokes the service account or it expires.
  It is the trust line the threat model already draws (the store is as
  readable), but this spec makes the token reachable to every command a
  session runs through signet, so it is written in as a stated residual
  (S7.4; Q10, d784).
- **Trade-off: per-manager reference rules against one rule.** Proton Pass
  takes a name with any character but `/`; 1Password takes letters, digits,
  `-`, `_`, `.` and spaces, and any other name goes by its ID (S3.3). One
  shared rule would either refuse valid Proton names (F41) or let through
  1Password names it can't resolve. Each backend checks its own (Q9).
- **Boundary:** no Grimoire file changes. linear-app's lines 677 to 686 are
  PACT-231's, and this work stays off them.

<!-- toc -->

- [S1 What exists today](#s1-what-exists-today)
- [S2 The setting and the backend](#s2-the-setting-and-the-backend)
- [S3 References](#s3-references)
- [S4 The 1Password backend](#s4-the-1password-backend)
- [S5 The Proton Pass backend, moved](#s5-the-proton-pass-backend-moved)
- [S6 linear-app](#s6-linear-app)
- [S7 The pact's text, install, guard, threat model and docs](#s7-the-pacts-text-install-guard-threat-model-and-docs)
- [S8 Tests](#s8-tests)
- [S9 Acceptance claims](#s9-acceptance-claims)
- [S10 Tickets, route and rollback](#s10-tickets-route-and-rollback)
- [S11 What needs the owner](#s11-what-needs-the-owner)
- [S12 Left open](#s12-left-open)

<!-- /toc -->

## S1 What exists today

1. **signet is Proton Pass only.** `pact/tools/signet.mjs` runs `pass-cli`
   with each provider's agent token (0026 S3, S4). The Proton-specific parts
   are:
   - the program pin and its name check;
   - the token's shape;
   - the `PROTON_PASS_*` environment;
   - the login, its lock, and the `info` check;
   - the `pass-cli` calls for `run`, `list`, `status` and `forget`;
   - the `pass://` reference check;
   - the `FORBIDDEN_ARGS` words;
   - the refusal words that name Proton Pass;
   - the help text.
2. **References go through an env file** (0026 S5.3): `NAME=pass://...` lines
   in a temp file that `pass-cli run --env-file` reads. Its dotenv parsing is
   why a part may not hold a quote, `$`, backslash, `=` or `#` (F41).
3. **Everything that names the manager names Proton Pass:**
   - the rule text's template (`gate/render-core.mjs`, `TOOL_PARTS`, signet's row);
   - the dry run's WARN lines (`gate/install-core.mjs` `TOOL_WARNS`, signet and linear-app);
   - the Scriptorium page's tool rows (`builder/scriptorium.mjs`);
   - linear-app's reference check, refusals and help (`isRef`, `ref`, `NEXT.ref`, `grant/refused`, forget's lines);
   - its readiness check, which looks for a `pass-cli:` status line;
   - the threat model;
   - `docs/signet.md`, `docs/linear-app.md`, `docs/install.md` and `docs/reference.md`.

## S2 The setting and the backend

1. **A new setting, `password-manager`,** in the configuration's `settings`:
   `proton-pass` (the default) or `1password`. It is a choice, a new kind
   beside the number and switch kinds in `SETTINGS`
   (`gate/render-core.mjs`), with no part of its own in the rules file.
   - **Valid values** are those two exact strings. Any other refuses the
     render with `config-value`, as a bad number does: `settingOk` and
     `settingRule` gain the choice kind, and the rule names the two values.
   - **A project may not set it.** It is the machine's, like `agent-identity`.
   - **Unset** reads as `proton-pass`, so an install made before this change
     renders byte for byte as now.
   - **Where it shows:** the builder, the default configuration, the preset
     `builder/presets/level-3-full.json` (unset) and the Scriptorium page show
     it as a two-way choice under signet.
2. **signet reads the setting itself, every run,** from `~/.pact/config.json`
   under the account record's home (0026 S3.4). This is new code in signet,
   modelled on linear-app's `pactConfig` reader and `signetOn`.
   - **Fallback:** a missing file, a missing key or unreadable JSON reads as
     `proton-pass`.
   - **Any other value** refuses `manager` ("the password-manager setting is
     not proton-pass or 1password").
   - **A session can edit `config.json`,** so a steered session can switch
     the manager. That gains it nothing new, because one provider holds a
     token for at most one manager:
     - `setup` refuses `manager/other` while the provider still holds the
       other manager's token, with a `NEXT` line to run `forget` first.
     - `forget` clears the provider's state for both managers (S4.9).
     - A manager with no token refuses `token/missing`.

     So a switch reaches only a manager the owner set up for that provider.
     The threat model's reach line says "across the managers set up" (S7.4).
3. **The backend interface.** signet keeps one table, `BACKENDS`, keyed by
   the setting's value, inside `signet.mjs`. The rest of signet calls only
   these members:

   | Member | What it is |
   | --- | --- |
   | `id`, `label` | `proton-pass` / `Proton Pass`, `1password` / `1Password` |
   | `programs` | the program's allowed base names: `pass-cli` / `pass-cli.exe`, `op` / `op.exe` |
   | `scheme` | `pass://` or `op://` |
   | `checkRef(ref)` | the reference rule (S3) |
   | `checkToken(text)` | the token's shape |
   | `forbidden` | the words no call of signet's gives the program (0026 S3.3) |
   | `baseEnv(io, p, reason)` | the variables every call of the backend sets |
   | `strip(name)` | whether a caller variable is removed from `run`'s environment and the shim's |
   | `version(io, pin)` | runs the program's version call, returns the version |
   | `ready(io, p, pin, reason)` | makes the identity usable: Proton's `info`, then a login under the lock; 1Password's `whoami` |
   | `runArgs(child)` | the program's run call, its child the shim |
   | `listArgs(vault)` | the list calls |
   | `listRows(json, vault)` | the printed lines, or the `list/shape` refusal |
   | `forget(io, p, pin)` | the backend's own forget steps |
   | `words` | the refusal and help words that name the manager |

   A third manager (Bitwarden's `bws`, say) is one more row with no change to
   the modes, the log, the shim or the parser. The table stays in `signet.mjs`
   rather than in a module per manager. That needs no new installed file, no
   change to `PACT_MODULES` and no new deny rule for a module. Splitting it
   into files later is mechanical. ⚑ This session's pick against round 1's
   "one module per manager" (Q5), which this reads as one backend each.
4. **Each manager has its own store targets and files,** so switching the
   setting never hands one manager's token to the other's program:

   | | Proton Pass (as now) | 1Password |
   | --- | --- | --- |
   | Token target | `the-pact/signet/<p>/token` | `the-pact/signet/<p>/1password-token` |
   | Pin target | `the-pact/signet/pass-cli` | `the-pact/signet/op` |
   | Pin file | `pass-cli.json` | `op.json` |
   | Per-provider folder | `<p>/session/` | `<p>/op-config/` |

   All of these sit in signet's data folder and namespace, so the existing
   guard rows `the-pact-signet` and `the-pact/signet` cover them.
5. **The modes keep their shape.** `setup`, `run`, `list`, `status`,
   `forget` and `help` take the same options. `setup` uses the manager the
   setting names; there is no `--manager` option, so a session can't name one
   the owner didn't choose. `--pass-cli <path>` becomes `--program <path>`.
   `--pass-cli` stays accepted as a synonym with Proton Pass and refuses
   `usage` with 1Password.
6. **Refusal ids stay.** `pass-cli/missing`, `pass-cli/name`, `pass-cli/here`
   and `pass-cli/changed` keep their ids, which tests and linear-app match.
   - **Words that change:** these ids take their words, the `REASONS` line,
     the `NEXT` line or both, from the backend's `words`, since today they
     name Proton Pass, `pass-cli` or `pass://`:
     - `cloud`, `token/shape`, `token/missing` (`NEXT`);
     - `pass-cli/missing`, `pass-cli/name`, `pass-cli/here`, `pass-cli/changed`;
     - `login`, `secret`, `secret/env`, `command`, `reason`;
     - `list/shape`.

     With Proton Pass, every one of them reads byte for byte as now.
   - **New ids,** each with a `REASONS` and a `NEXT` line:
     - `manager` (S2.2);
     - `manager/other` (S2.2);
     - `program/old` (S4.2).

     `refusal-next.test.mjs` holds both backends' words to the same ids.
   - **The help text** comes from `words` too, and names the configured
     manager.
7. **status** prints a `manager: <id>` line first, then the lines it prints
   now. Its program line is `<program>: <path> <version>|missing`, so with
   Proton Pass it stays `pass-cli: ...` byte for byte.

## S3 References

1. **`--secret NAME=<ref>`** keeps its form. `NAME` keeps its rule (0026
   S5.2), and `OP_` joins the refused prefixes, for both managers.
   - **Names that steer the manager are refused.** S5.2 sets each `--secret`
     variable on the manager program itself, so a name may not be one signet
     strips or sets. These refuse `secret`, any case:
     - every name in `run`'s strip set (S4.3);
     - the allow-list names of 0026 S3.6, as `ALLOWED` holds them (`PATH`,
       `PATHEXT`, the temp variables, `SYSTEMROOT`, `XDG_RUNTIME_DIR`,
       `DBUS_SESSION_BUS_ADDRESS`, `LANG`, `LANGUAGE`, `LC_*`);
     - every `XDG_*` name, on purpose, since a config or data folder
       variable could point a manager elsewhere. `ALLOWED` itself doesn't
       change;
     - the home names (`HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`);
     - `PACT_SIGNET_NODE_OPTIONS`, the carrier S4.3 uses.

     signet also sets its own base variables after the `--secret` ones, so
     none of those can be overridden either. The attacker is 0026 S8.3's: a
     steered session, and a session's mistake.
   - **A command that is either manager's program** (`pass-cli`,
     `pass-cli.exe`, `op` or `op.exe`) refuses `command`, whatever the
     setting.
   - **The scheme:** a reference must start with the configured backend's
     scheme. The other scheme refuses `secret`, and the words say which
     scheme the setting takes.
   - **Where references are refused:** both schemes, `pass://` and `op://`
     (any case), refuse anywhere outside a `--secret`, whatever the setting.
     That covers the reason, a command word and a variable in the caller's
     environment (`secret/env`), since either program may resolve a reference
     it finds there.
2. **Proton Pass parts (F41):** `pass://<vault>/<item>/<field>`, three parts.
   - **Banned:** a control, format, or line or paragraph separator character
     (`\p{Cc}\p{Cf}\p{Zl}\p{Zp}`), a `/`, and a leading `-`.
   - **Also refused:** a part that is empty or only spaces.
   - **Now allowed:** quotes, `$`, backtick, backslash, `=` and `#`.
   - **Why it's safe:** S5.2 drops the env file, so no dotenv parser reads
     them any more.
   - **Not yet known:** whether `pass-cli` expands `$VAR` inside a reference
     it finds in its environment, as `op` does. If it did, a caller
     variable's value could go to Proton as an item name. C11 checks it on the
     stack's top head. If C11 shows any expansion, `$` and the backtick go
     back on Proton's banned list before the stack merges (S10.2).
3. **1Password parts:** `op://<vault>/<item>/[<section>/]<field>`, three or
   four parts.
   - **Allowed in a part:** `[A-Za-z0-9._ -]`, never starting with `-`, never
     empty or only spaces. That is 1Password's documented set, and a
     26-character ID fits it.
   - **No query part.** A `?` falls outside the set, so `?attribute=` and
     `?ssh-format=` are never sent.
   - **No `$`.** `op` would expand `$VAR` inside a reference into a variable,
     so the reference used could differ from the one logged.
   - **Refusal:** a part outside the set refuses `secret`. Its `NEXT` line says
     to give that vault, item, section or field by its ID, which
     `list` prints for items.
4. **list's `--vault`** follows the backend's part rule.
5. **The use log** (0026 S7) keeps references as given, and adds
   `manager: <id>` to each line.

## S4 The 1Password backend

1. **The identity is a 1Password service account per provider** (Q2). The
   owner makes it in the 1Password web app or with
   `op service-account create`:
   - **its grant:** `read_items` only, on the vault or vaults kept for agents;
   - **its expiry:** set at creation (`--expires-in`). `docs/signet.md`
     recommends one, since any command run through signet can read the token
     (S7.4).

   Its token starts `ops_`. 1Password fixes a service account's vaults and
   permissions when it is created: to change them, the owner makes a new
   account and runs setup again. `docs/signet.md` says how, and gives the
   rate limits. A service account has no login and no session: `op` reads the
   token from `OP_SERVICE_ACCOUNT_TOKEN` on each call.
2. **setup with 1Password:**
   - **Unchanged from 0026 S4.2:** the cloud refusal, the terminal check, the
     program search and pin, printing the path found before the prompt, and
     the hidden read.
   - **The program:** its base name must be `op`, or `op.exe` on Windows.
     Another name refuses `pass-cli/name`, whose words name `op`.
   - **The version:** `op --version` must print a bare version, `\d+\.\d+\.\d+`
     with an optional suffix. Anything older than 2.18.0, the first version
     with service accounts, refuses `program/old`, whose `NEXT` line says to
     update `op`.
   - **The token's shape:** `^ops_[\x21-\x7e]{16,}$`, with no whitespace.
     Anything else refuses `token/shape`.
   - **Then:** it writes the token and the pin to the store (S2.4), makes
     `<p>/op-config/` (mode `0700`) and runs `op whoami` with the token.
     - Exit 0 prints `signet: <p> ready`.
     - Any other exit deletes the token and that folder, puts back the pin it
       found, and refuses `login`, whose words say to check or rotate the
       service account's token in 1Password.
   - **Setup again** replaces the token, with no logout, since there is no
     session.
3. **Every `op` call's environment**:
   - **The allow-list environment** of 0026 S3.6, with the home variables
     from the account.
   - **Plus these:**
     - `OP_SERVICE_ACCOUNT_TOKEN`, the token, read from the store just before
       the call;
     - `OP_CONFIG_DIR`, set to `<p>/op-config/`;
     - `OP_CACHE=false`, so no cache daemon shared with the owner's own `op`
       holds the data (d784).
   - **Never any other `OP_*` variable.** In particular never `OP_CONNECT_HOST`
     or `OP_CONNECT_TOKEN`, which take precedence over the service account;
     `OP_RUN_NO_MASKING`, which turns masking off; `OP_DEBUG`; `OP_FORMAT`; or
     `OP_ACCOUNT`.
   - **`run`'s environment** is the caller's cleaned one, as 0026 S3.6 says for
     Proton, for both managers.
     - **The strip set:** signet removes, any case:
       - every `OP_*` and every `PROTON_PASS_*` variable;
       - 0026's `PASS_LOG_LEVEL`, `RUST_LOG`, `RUST_BACKTRACE`, proxy and TLS
         variables;
       - Go's `GODEBUG` and `GOTRACEBACK`, since `op` is assumed to be a Go
         program and `GODEBUG` can make its HTTP client print headers;
       - `NODE_OPTIONS`, since the shim is a Node process that, with
         1Password, holds the token. An `--inspect` there would open a
         debugger port on it, and a report flag would write its environment
         to a file. signet carries the caller's value as
         `PACT_SIGNET_NODE_OPTIONS`, and the shim moves it back to
         `NODE_OPTIONS` in the command's environment only. `--secret` refuses
         that carrier name (S3.1).
       - `NODE_DEBUG`, since its `child_process` output prints the shim's
         spawn environment, the resolved values, in a form masking can miss.
         It isn't carried (PACT-235 Test round 1). In signet's own process
         stripping can't help, since Node reads it at start: every mode but
         help refuses `node-debug` while it is set, before any store call or
         spawn, so the login's token never reaches its debug output (0026
         S4.5; PACT-235 Test round 2).
     - **Then it adds,** in order: the `--secret` variables (S5.2), then the
       backend's base variables, so a base variable is never overridden.
4. **The pin check runs before every `op` call that gets the token:**
   `whoami` (for setup, `run`, `list` and `status`), `run` and `list`. With Proton it runs only before the login.
   It compares path, name and SHA-256, as 0026 S3.5 does. A difference refuses
   `pass-cli/changed`, whose words name `op`.
5. **The calls**, each by the pinned path, in a fresh empty folder with no
   shell, as 0026 S3.7 says:

   | Call | When | Output |
   | --- | --- | --- |
   | `op --version` | setup | the version, parsed |
   | `op whoami` | setup, and before each `run` and `list`, as `ready` | exit status only; the rest is discarded |
   | `op run -- <process.execPath> <signet.mjs> --child <working folder> -- <command...>` | `run` | the command's, through |
   | `op vault list --format json` | `list` | vault names |
   | `op item list --vault <name> --format json` | `list --vault` | item titles and ids |

   - **Time limit:** 60 seconds on every call but `run`.
   - **Forbidden words**, which no call gives `op` before its first `--`:
     `read`, `inject`, `get`, `create`, `edit`, `delete`, `share`, `move`,
     `document`, `service-account`, `connect`, `signin`, `account`, `user`,
     `group`, `plugin`, `--reveal`, `--no-masking`, `--debug`,
     `--session`, `--account` and `--config`. The vault name after `--vault`
     is a value, as with Proton's `--vault-name`.
6. **The shim** (0026 S4.6) strips every `OP_*` and every `PROTON_PASS_*`
   variable, whatever the manager, and points both `PROTON_PASS_SESSION_DIR`
   and `OP_CONFIG_DIR` at its own empty folder.
   - **What it gives:** the command's own environment holds neither the token
     nor a config folder signet made. An `op` or `pass-cli` the command starts
     finds neither the agent's state nor the owner's default one.
   - **What it doesn't stop:** the shim's own starting environment, and
     `op`'s, still hold the token while the command runs. The command, running
     as the owner, can read it from its parent (S7.4). The shim is a guard
     against accidents, not against the command.
7. **Masking** is `op run`'s, never turned off. 1Password calls it best
   effort. The help and `docs/signet.md` give the same limits as Proton's
   (0026 S5.6).
8. **The reason.** `--reason` stays required and checked. 1Password records
   no reason, so it goes only to `uses.jsonl`, which any process running as
   the owner can rewrite. 1Password's own record of the service account's use
   is the only trail off the machine (S7.4).
   - **The help** says so when the setting is `1password`, and keeps Proton's
     "it leaves the machine" line when it is `proton-pass`.
   - **Rate limits.** Each `run` and `list` makes one `whoami` and the
     resolve calls of `op run`. Those count against the service account's
     hourly read limit and the account-wide daily one, which the owner's
     other service accounts share. A looping session can use them up.
     `docs/signet.md` says so.
   - **A throttled call** looks like any failed `whoami` from signet's side,
     so `login`'s `NEXT` line with 1Password names both causes: check the
     token in 1Password, or wait out the rate limit (`op service-account
     ratelimit`, run by the owner).
9. **forget, whatever the setting,** clears the provider's state for both
   managers. A setting value no row has refuses every other mode with
   `manager`, never forget. It runs each manager's steps when any of that manager's state
   for the provider is there (its token, Proton's session folder or keyring
   key, `<p>/op-config/`) or when the store doesn't answer, so a retry after
   a part-failed forget still clears what was left. Only Proton's
   `pass-cli logout` call depends on Proton's pin being present. Proton's
   steps are 0026 S6.3's. This lets S2.2's `manager/other` refusal name one
   way out. The 1Password steps:
   - deletes `<p>/op-config/`;
   - deletes the token from the store;
   - deletes the 1Password pin record and `op.json` when no provider has a
     1Password token left;
   - has no logout and no keyring entry to delete;
   - goes through every step whatever the one before did, and says which
     failed (0026 S6.3);
   - ends with "revoking the service account is yours, in 1Password".
10. **status with 1Password** prints `session: open` when `whoami` exits 0
    with the token, and `closed` otherwise. It asks only while the token is
    present.

## S5 The Proton Pass backend, moved

1. **No change from the outside** but S2.5's `--program`, S2.6's words,
   S2.7's `manager:` line, S3.1's refused names and `op` refusals, S3.2's
   wider parts, S4.3's strip set (a Proton command no longer sees the
   caller's `OP_*`, `GODEBUG`, `GOTRACEBACK` or `NODE_DEBUG`), S4.3's
   `node-debug` refusal, and S5.2:
   - **unchanged:** the same `pass-cli` calls, environment, login, lock,
     session, pin and forget;
   - **still never:** a fallback to `PROTON_PASS_KEY_PROVIDER=fs`.
2. **No env file, for both managers (Q11).** `run` sets each `--secret`'s
   `NAME=<ref>` directly in the environment of the program's `run` call, and
   passes no `--env-file`.
   - **Who resolves them:** `pass-cli run` (0026 S3.6) and `op run` both
     resolve references found in their environment.
   - **What goes:** the temp env folder, its file, the file's cleanup and
     signal handling (0026 S5.3).
   - **Proton's call** becomes
     `<pinned path> run -- <process.execPath> <signet.mjs> --child <working folder> -- <command...>`.
   - **The secret variables never meet other references:** the caller's
     environment was already refused if it held any reference (S3.1), so
     signet's `--secret` variables are the only ones present.
   - **C11 checks it live** for each manager: a reference set this way
     resolves, is masked, and doesn't reach the command as a reference.
3. **F19 and F20 stay as they are** (Q6), noted in S12 with a follow-up issue:
   - F19: Proton's keyring-only key provider fails where no OS keyring answers;
   - F20: forget's `pass-cli` key name is recorded on Windows only.

## S6 linear-app

1. **References follow the setting.** `isRef` takes the configured backend's
   scheme and part rule. It imports nothing from signet: it carries the same
   two rules, and a test holds the two to the same cases.
   - **Settled once, at the start:** linear-app reads the setting from the
     same file and falls back the same way (S2.2), once per invocation. Any
     other value refuses `manager`, a new linear-app id with its own `REASONS`
     and `NEXT` lines, held by `refusal-next.test.mjs`.
   - **linear-app.json:** an entry with the other scheme reads as no entry.
     `setup` refuses `ref` for it, with words naming the configured scheme.
   - **Switching managers** means running `linear-app setup` again with
     references of the new scheme. `docs/linear-app.md` says so.
2. **Readiness.** setup's check of signet's status takes the program line
   for the configured manager: `pass-cli: ` or `op: `, not `missing`.
3. **Words.** The refusal and help words that say "Proton Pass" take the
   backend's label: `ref`, `NEXT.ref`, `NEXT.grant/refused`, forget's closing
   line, the rotate `NEXT` line and the help's reference line.
   - **Lines 677 to 686 are not touched** (PACT-231).
   - **One new refusal id,** `manager` (S6.1); no other.

## S7 The pact's text, install, guard, threat model and docs

1. **The rule text.** signet's `TOOL_PARTS` template gains a placeholder,
   `__PACT_MANAGER__`, which the render fills with the setting's label:

   > When it needs one I have not saved yet, ask me to save it in
   > __PACT_MANAGER__, in the vault kept for agents only, and reach it by its
   > __PACT_MANAGER__ reference the same way.

   - **The rest of the bullet stays as it is**, and with Proton Pass the
     rendered text stays byte for byte.
   - **Its row in `docs/rule-reasons.md`** names the setting.
   - **The default configuration is rebuilt** (`node builder/default-config.mjs`).
2. **The install's lines.** The dry run's WARN lines for signet and linear-app
   (`TOOL_WARNS`) take the manager:
   - **Proton Pass:** as now, word for word.
   - **1Password, for signet:** " and runs 1Password's CLI with each
     provider's service-account token, kept in the platform's secret store, or
     a file you chose on Linux, and passed to each `op` call, where a command
     run through signet can read it; it fetches secrets from 1Password into one
     command at a time; each use's reason stays in signet's local log. Its deny
     rules on direct op use are a speed bump, not a gate."
   - **1Password, for linear-app:** " and holds each provider's Linear token
     in the platform's secret store, or a file you chose on Linux, with
     references to the Linear client in 1Password; it mints through signet,
     which reads the items as a 1Password service account, and sends the mint,
     the revoke of any token it replaces or refuses, and each Linear connector
     call to Linear. It needs signet."
   - **A choice that isn't valid** refuses the dry run as S2.1 says.
3. **Guard rules,** on the `signet` switch, beside 0026 S8.3's rows, whatever
   the setting:
   - **deny words** `op` and `op.exe`;
   - **a contains rule** on `OP_SERVICE_ACCOUNT_TOKEN`.

   They have one reason text, which says a session reaches 1Password only
   through signet and names its help. Their attacker is the one 0026 S8.3
   names: a steered session (`Text steers a session`), and a session's
   mistake. They are a speed bump, as 0026 says. With Proton Pass chosen they
   still deny a direct `op` call, which signet never makes. ⚑ This session's
   pick, cheaper than rendering rows by setting; `docs/signet.md` says so.
4. **The threat model,** each where 0026 S8.4 put Proton's lines:
   - **Agent identities, a framing the owner set (relayed by the lead, 2026-12-07):**
     the pact treats an agent identity (the GitHub app, Linear app and
     password-manager accounts each provider acts as) as it treats a
     person's identity. Steering a session into misusing one is defended
     the way a person is defended against phishing and other social
     engineering: pretexting, impersonation, a planted link or file, an
     urgent request from a source that seems trusted. The defences are the
     same kind: least grant per identity, an expiry where the provider
     offers one, an off-machine record to notice misuse, and revoking the
     identity as the answer to a leak. It sits in the class below, `Agents
     share your OS user`, beside the credentials it covers, and `Who counts
     as you` points to it (the lead's pick d796; `Text steers a session` is
     named inside it). Its words are the owner's framing. It adds no guard and moves no accepted class.
   - **A new class in `Accepted threat classes`, the owner's (relayed by the
     lead, 2026-12-07): agents share your OS user.** Every agent runs as the
     owner's own OS user. So whatever of the owner's a session can read on
     disk lies outside the per-agent identity boundaries: the owner's own
     `gh` login, git credentials, SSH keys and browser cookies, besides
     signet's and the apps' tokens (`Key at rest`). The agent identities
     narrow what a session posts as. They don't narrow what it can read.
     - **The chart:** a point `Agents share your OS user: [0.50, 0.88]`,
       likely once a session is steered and severe, since those credentials
       reach everything the owner can. ⚑ The placement is this session's
       pick, and the owner moves it on a different judgment.
     - **The bullet**, beside the others: what the class covers, as above,
       with `Who counts as you` pointing to it for the owner's own
       credentials.
     - **An optional mitigation, never a pact default:** run the agents
       under a second OS user that holds only the agent accounts and has no
       access to the owner's user. That adds a boundary at the OS-user
       level. It is the person's choice, since it is a heavy setup, and the
       pact never pushes it. The text names it as a choice and adds no
       guard, check or install step.
   - **`Scope`'s external providers:** 1Password, when the owner chooses it,
     excluded as Proton Pass is.
     - **What it receives:** each provider's service-account token on every
       call, the items each `run` reads, and the device and client details
       `op` sends.
     - **What it keeps:** whether it keeps a record of the service account's
       use on every plan is unverified, and C11 records it. `op`'s telemetry
       is not documented.
     - **The reason:** signet sends it none.
   - **`What leaves the machine`:** the same, under signet's line.
   - **`Text steers a session`, a stated residual (Q10, d784; the owner
     accepted it, relayed by the lead, with an expiry on each service
     account):** with
     1Password, the token itself sits in the environment of every `op` call
     signet makes, and in the starting environment of signet's shim, for as
     long as an `op run` command runs.
     - **Who can read it:** the command a session runs through signet can read
       it from its parent in one line and print it unmasked, and so can any
       other process running as the owner. The shim keeps it only out of the
       command's own environment (S4.6), against accidents. signet keeps the
       caller's `NODE_OPTIONS` off the shim (S4.3), so a debugger port or a
       diagnostic report doesn't carry the token past the owner's processes.
     - **What it buys:** a token used off the machine reads every item the
       service account can see, until the owner revokes it or it expires.
       Nothing on the machine records that use; 1Password's own record, if the
       plan keeps one, is the only trail.
     - **Against Proton Pass:** there the token lives only in the login call,
       and the open session folder is the live credential instead, for about
       two hours.
     - **signet's reach line:** "the union of every provider's grants" becomes
       "across the managers set up" (S2.2).
   - **`Key at rest`:** the service-account tokens, kept as the agent tokens
     are, with the same accident-only line. Revoking the service account in
     1Password is the answer to a leak.
   - **The tools section, signet's entry:** references in the run call's
     environment, with no env file. The pin is checked before every `op` call
     with 1Password.
5. **Docs:**
   - **`docs/signet.md`:**
     - choosing the manager (the setting, and that each manager has its own
       token);
     - 1Password's setup: install `op` 2.18.0 or later (the `.zip` with its
       `op.sig`, or a package manager), make one read-only service account per
       provider on the agents' vault, with an expiry, then `setup`;
     - that a command run through signet can read the token (S7.4), and that
       revoking the service account in 1Password is the answer to a leak;
     - the rate limits, the account-wide daily one included, and that the
       reason stays local;
     - forgetting and revoking;
     - names that need an ID;
     - that the `op` deny rows hold with either manager.
   - **`docs/linear-app.md`:** references in the configured scheme, and
     switching managers.
   - **`docs/install.md`'s tools block and `docs/reference.md`:** the setting
     and the manager-neutral words.
   - **`builder/scriptorium.mjs`'s tool rows:** "your password manager (Proton
     Pass or 1Password)".
   - **Housekeeping:** this spec's line in `docs/spec/README.md`;
     `node docs/toc.mjs` for docs whose headings change; a dated log, since the
     rules file and the gate change.

## S8 Tests

All against fakes, in `gate/tests/signet.test.mjs`,
`gate/tests/linear-app.test.mjs`, `gate/tests/install-core.test.mjs`,
`gate/tests/guard.test.mjs`, `gate/tests/refusal-next.test.mjs` and the render
and builder tests that read settings. A fake `op` is a recorded spawn, as the
fake `pass-cli` is now. No test runs a real `op` or `pass-cli`.

1. **The backend table:** both rows have every member; an unknown setting
   refuses `manager`; a missing file or key reads as `proton-pass`.
2. **References:**
   - **Proton:** a part holding a quote, `$`, backslash, `=` or `#` passes,
     and one holding a control character, a `/` or a leading `-` refuses.
   - **1Password:** a section part passes; a `$`, `?`, `=` or quote refuses,
     with the ID hint.
   - **Wrong scheme:** a reference in the other manager's scheme refuses, and
     either scheme in a caller variable refuses `secret/env`.
   - **Names:** one bad case for the family of refused `--secret` names
     (`RUST_LOG`, any case), and a command named `op` refusing `command` with
     Proton Pass chosen.
3. **run:**
   - **No env file:** the program's run call carries the `--secret` variables
     in its environment, and no `--env-file`.
   - **With 1Password,** the call's environment:
     - holds the token, `OP_CONFIG_DIR` and `OP_CACHE=false`;
     - holds no caller `OP_*` variable: `OP_CONNECT_HOST` and
       `OP_RUN_NO_MASKING` planted by the caller are gone, and so is a planted
       `GODEBUG`;
     - holds no caller `NODE_OPTIONS`, while the command's environment holds
       the caller's value again (S4.3).
   - **The shim** strips `OP_SERVICE_ACCOUNT_TOKEN` and every `OP_*` and
     `PROTON_PASS_*` variable, and points both folders at its empty one.
4. **The pin:** with 1Password, a changed `op` refuses `pass-cli/changed`
   before `whoami`, `run`, `list` and `status`'s `whoami`, each one, and no
   call got the token.
5. **setup and forget with 1Password:**
   - **setup:** a bad token shape, a wrong program name, an `op` older than
     2.18.0, and a `whoami` failure each leave no token, no config folder and
     the pin as it was.
   - **setup with the other manager's token** for that provider refuses
     `manager/other`.
   - **forget:** each step runs past a failed one, and it clears both
     managers' state. A Proton session folder left with no token, as after
     a part-failed forget, is still removed.
6. **Proton unchanged:** the existing signet tests pass, with only the env-file
   ones rewritten for S5.2. The rendered rules file with the setting unset
   equals today's, byte for byte, and so does the Proton WARN line.
7. **The render and the install:** `password-manager: 1password` renders
   "1Password" into the rule text and the WARN lines; a third value refuses; a
   project file that sets it refuses.
8. **The guard:** `op`, `op.exe` and `OP_SERVICE_ACCOUNT_TOKEN` are denied
   with signet on, in Claude Code's rules and in `rules.json`. One bad case
   each, as AGENTS.md asks for a new family.
9. **linear-app:** `isRef` with each setting, and its cases shared with
   signet's; readiness with an `op:` line; a bad setting refusing `manager`.
10. **The refusal tables:** `manager`, `manager/other` and `program/old` in
    signet, and `manager` in linear-app, each have their `NEXT` line, and
    both backends' words cover every id.

## S9 Acceptance claims

- **C1 The setting.** `password-manager` takes `proton-pass` or `1password`,
  defaults to `proton-pass`, refuses any other value with `config-value`, and a
  project can't set it. Unset, the rendered rules text and signet's and
  linear-app's WARN lines are byte for byte today's. The guard rows S7.3 adds
  are the only change to a signet-on install. (S2.1, S8.6, S8.7)
- **C2 One backend table.** signet's modes reach the manager only through
  `BACKENDS`'s members; signet reads the setting each run, with the fallback
  S2.2 gives, and each manager has its own token, pin and folder. (S2.2–S2.4,
  S8.1)
- **C3 References per manager.** Proton parts ban only control characters,
  `/` and a leading `-` (F41); 1Password parts take 1Password's set, with a
  section, and nothing else; a wrong scheme refuses; either scheme refuses
  outside `--secret`. (S3, S8.2)
- **C4 No env file.** Both managers' run calls carry the references in their
  environment, with no temp file. (S5.2, S8.3)
- **C5 The 1Password calls.** Exactly S4.5's calls, with S4.3's environment
  and no caller `OP_*` variable, the token in each call that needs it and
  never on a command line, the pin checked before each. (S4.3–S4.5, S8.3,
  S8.4)
- **C6 The shim.** The command's own environment holds neither manager's
  token, session variable nor config folder. This claim covers the command's
  own environment only: reading it from the parent is the S7.4 residual.
  (S4.6, S8.3)
- **C7 setup, status, forget with 1Password.** As S4.2, S4.9 and S4.10 say,
  failures included. (S8.5)
- **C8 Proton unchanged.** Every existing Proton behaviour but S5.1's
  listed changes holds, by the existing tests. (S5, S8.6)
- **C9 linear-app.** References, readiness and words follow the setting.
  (S6, S8.9)
- **C10 Text, install and guard.** The rule text, the WARN lines, the guard
  rows, the threat model's entries (Q10's residual included), the docs and
  the Scriptorium rows, as S7 says. (S7, S8.7, S8.8)
- **C11 Live, by the owner, at Test** (Q7). On the stack's top head, on the
  owner's machine, by hand:
  - **1Password:** install `op`, make one read-only service account for one
    provider, set `password-manager` to `1password`, install, run `setup`.
    Then:
    - `status` shows `session: open`;
    - `list` prints the vault;
    - `run` with a reference whose item name holds a space prints the value
      masked from `sh -c 'echo $X'` or the PowerShell equivalent, both to the
      terminal and piped (`| cat`, or `| Out-String` in PowerShell);
    - the command's environment holds no `OP_*` variable;
    - the exit status of `sh -c 'exit 7'` comes back as 7;
    - Ctrl+C stops the command;
    - killing signet's own process alone, during a long command, leaves no
      `op` or shim process running;
    - `forget` clears it.

    It records, as facts for the threat model:
    - whether the shim, the command's parent, holds
      `OP_SERVICE_ACCOUNT_TOKEN`, yes or no, never the value;
    - the file names, never their contents, left in `<p>/op-config/` after a
      `run`;
    - whether the owner's 1Password plan shows the service account's use.
  - **Proton Pass:** with the setting back on `proton-pass`, one `run` with a
    reference whose item name holds `=` and `#` resolves and masks, which
    checks S3.2 and S5.2 against the real `pass-cli`. A second `run` names an
    item whose title holds `$HOME` and `${HOME}` literally, and it must resolve
    to that item, not to an expanded name. A third names an item whose title
    holds `?`, a backtick and a backslash, and it must resolve to that item;
    on a mismatch, those characters go back on the banned list (PACT-235 Test
    round 1).

  The result, with no value, goes on the issue.

  **Stop conditions.** A failed C11 step stops the stack from leaving draft:
  - **Exit status or signals:** if the exit status or signals don't pass
    through, or signet's kill leaves processes, Design reopens for T2.
  - **Masking:** masking that fails when piped reopens Design for T2.
  - **Proton `$` expansion:** if Proton expands `$`, `$` and the backtick go
    back on Proton's banned list before the merge (S3.2).
  - **Proton without the env file:** if Proton's references set in the
    environment don't resolve or don't mask, Design reopens for T1, and
    Proton keeps its env file (0026 S5.3), with F41's old bans on `=`, `#`
    and quotes.

## S10 Tickets, route and rollback

1. **Route:** sensitive (auth), Thorough. The security pair and the spec
   pair read this spec; the security pair and the QA pair read each ticket's
   diff.
2. **Three tickets,** each a sub-issue of PACT-232 and its own session,
   stacked, since each changes `signet.mjs` (Q8):

   | Ticket | Builds | Closes |
   | --- | --- | --- |
   | T1 The backend table | `BACKENDS` with the Proton row; the setting read by signet (with only `proton-pass` valid until T2); refs per backend (F41); no env file; the `manager:` status line; their tests | C2, C3 (Proton half), C4 (Proton half), C8 |
   | T2 The 1Password row | the 1Password row, its setup, run, list, status and forget; the shim's `OP_*` handling; its tests | C3, C4, C5, C6, C7 |
   | T3 The setting, the text and linear-app | the `SETTINGS` choice kind and its builder, preset and Scriptorium rows; the rule text placeholder; the WARN lines; the guard rows; linear-app; the threat model; docs; generated files; the dated log | C1, C9, C10 |

   - **Each ticket's build is done** when its claims' tests pass under
     `athanor run changed`, which picks up the install tests T3's install
     changes reach.
   - **No host runs:** the owner has said "I don't want any host tests". So
     no ticket runs the tests on the host, even where athanor can't; the type
     check runs in CI's `gate` job. Where athanor can't run, a ticket's build
     is done when CI's three jobs pass on its pushed draft head, with the
     reason on the issue.
   - **Its Test evidence** is CI's `gate`, `gate-macos` and `gate-windows`
     passing on its reviewed head.
   - **C11 runs on T3's head** before the stack leaves draft, under its stop
     conditions (S9).
   - **T3 files the F19 and F20 follow-up issue,** one issue for both, on
     Linear. It is the only follow-up issue this spec files.
3. **Files:**
   - **Changed:**
     - `pact/tools/signet.mjs`;
     - `pact/tools/linear-app.mjs` (not lines 677 to 686);
     - `gate/render-core.mjs` (`SETTINGS`, signet's `TOOL_PARTS` row);
     - `gate/install-core.mjs` (`TOOL_WARNS`, `GUARD_RULES`);
     - `builder/*` for the setting;
     - `builder/presets/level-3-full.json`;
     - `builder/default-config/`;
     - the tests S8 names;
     - the docs S7.5 names;
     - `docs/threat-model.md`;
     - `docs/rule-reasons.md`.
   - **Not changed:** `pact/tools/keystore.mjs`, `gh-app.mjs`, `poster.mjs`,
     the install pin's shape, or any Grimoire file.
4. **Rollback:**
   - **Before reverting T2 or T3,** run `signet forget --provider <p>` for
     each provider set up with 1Password, and set `password-manager` back to
     `proton-pass`, or remove it.
   - **Reverting T3** with the setting on `1password` leaves an unknown
     setting, which the older render refuses, so remove it first.
   - **Reverting T1** puts the env file back. Nothing in the store moves,
     since Proton's targets don't change. Before reverting it, run
     `linear-app setup` again for any provider whose references hold a
     character the old rule refuses, with references it accepts.
   - **Revoking the service accounts** in 1Password is the owner's step,
     needed only if a token may have leaked.

## S11 What needs the owner

Each item below is open until the owner confirms it. None holds up a build.
All of them are due before the stack leaves draft, the step that is hard to
undo. Items 2 and 3 are settled. The owner accepted Q10's residual and the
scope change before C11 ran, as relayed by the lead. If C11 shows the plan
keeps no record of the service account's use, S7.4's "the only trail"
becomes "no trail", and that one fact goes back to the owner.

1. **The route and tier:** sensitive (auth), Thorough. These are the lead's
   picks (d781, d792).
2. **Q1 to Q11:** the lead's picks (d781, d784, d792). **Q10 is accepted by
   the owner** (relayed by the lead, 2026-12-07), with an expiry on each service account: any
   command run through signet with 1Password can read the token from its
   parent and use it off the machine (S7.4).
3. **The scope change is accepted by the owner** (relayed by the lead, 2026-12-07), with the
   agent-identity framing in S7.4: 1Password as a new excluded provider in the threat
   model's `Scope`. A new crossing sends each provider's token to it on every
   call (S7.4).
   The owner also set the agent-identity framing and the new class "Agents
   share your OS user", with the second OS user as an optional mitigation
   (S7.4). Only that class's chart placement is this session's pick.
4. **C11, the live check,** is the owner's, on their machine, with their
   1Password account. This spec reads "I don't want any host tests" as the
   gate's test runs, not C11, which is a hand check of the real programs.
   Settled: C11 stands, since it is not a gate run (the lead's pick, d793).
5. **The standards pair at Test** (conventions and reader) would be a third
   lens pair beside the QA and security pairs. It would read the renamed
   option, the new status and log lines, the setting key and the docs. The
   owner picks whether it runs. Settled: it doesn't run (the lead's pick, d793).
6. **This session's own picks, flagged:**
   - the backend table in one file (S2.3);
   - the `op` deny rows whatever the setting (S7.3);
   - `--program` with `--pass-cli` kept as a synonym (S2.5);
   - two security mediums found in the final round, fixed here rather than
     brought back as open trade-offs: the caller's `NODE_OPTIONS` kept off
     the shim (S4.3), and forget clearing a manager's state whenever any of
     it is left, not only when its token is (S4.9). Settled: both kept,
     with the class's chart placement (the lead's pick, d793). The
     agent-identity framing stays in the threat model, not the rules file
     (d793).

## S12 Left open

- **F19:** with no OS keyring answering (headless Linux, WSL), Proton's
  login fails, with no fallback to `PROTON_PASS_KEY_PROVIDER=fs`. Trigger: an
  owner on such a host; then a setup option with the key beside the store.
- **F20:** forget deletes `pass-cli`'s keyring entry on Windows only; its
  macOS and Linux form is unrecorded. Trigger: a C11-style run on each,
  recording the entry's name.
- **Bitwarden (`bws run`)** as a third row. Trigger: the owner's ask.
- **1Password Connect and the desktop-app sign-in:** neither is supported.
  Connect needs a server; the desktop app prompts for each sign-in.
- **Whether `op run` forwards signals and the exit status,** and what its
  JSON list rows hold, aren't documented. C11 records them. A list row whose
  shape differs is withheld, as now.
- **C11 on macOS and Linux:** the owner's machine is Windows, so `op`'s
  cache daemon (off by `OP_CACHE=false`) and its checks on the config
  folder's `0700` mode never run live. Trigger: the first owner run on macOS
  or Linux, which repeats C11 there.
- **A per-call check of `op.exe`'s Authenticode signature** on Windows,
  beside the hash pin. Trigger: the owner's ask.
