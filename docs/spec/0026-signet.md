# Spec: signet, the agent's password-manager tool, on a shared key store

Status: draft 3, after the Design rounds (two, the second final; the spec
pair and the security pair each time), with their fixes folded in.
PACT-165. A delta on [0024](0024-gh-app-unix-stores.md) (PACT-37): its store
interface (S1) and backends (S2, S3) move out of `gh-app.mjs` into a shared
module, unchanged. The spec counts once it is on `main`.

- **Business driver:** the owner's ask: agents use the owner's password
  manager by themselves, "so that secret access is properly documented and
  gated by how the user sets up their password manager", through a tool like
  the poster, with no separate skill. Where nothing else decides, take the
  option that is cheaper to reverse.
- **Trade-off: a closed command set against pass-cli's full reach.** signet
  runs a fixed list of `pass-cli` calls and passes no caller words to
  `pass-cli` as options. Agents can't create, edit or trash items through it,
  and nothing it runs prints a value. The issue's "never shows them" decides
  it.
- **Trade-off: no reveal at all against reveal for the owner.** The issue asks
  that signet refuse reveal for agent callers. signet has no reveal path for
  any caller (S3.3): an agent caller can't be told apart from the owner by
  anything a session can't set, and the owner reads values with their own
  Proton Pass login. Brought to the owner in S14.1.
- **Trade-off: unattended use against a prompt on each use.** Once signet is
  on, a session steered by outside text can put any secret the agent identities
  can see into a command it writes, and send it anywhere (S8.4). An ask rule
  on `signet.mjs run` would prompt in Claude Code on each use, but it costs
  the unattended use the owner asked for, and it holds in no other harness.
  A steered session that works at it can also take an agent's token itself
  (S8.4), which works off the machine until it expires. The business driver
  takes unattended use; the grant and its expiry (S4.1) are the bound.
  Brought to the owner in S14.5.
- **Trade-off: a speed bump against a wall.** The machine and every process
  the owner starts are trusted (threat model, Scope). The guard (S8.3) stops a
  session's mistake and a steered session on the plain routes; a nested shell,
  an editor tool or an unguarded harness goes around it (ADR 0175). Any process
  running as the owner can read the agent tokens and use an open session.
- **Trade-off: opt-in against on by default with agent identity.** The owner
  wondered whether signet should come on with the identity switch. The agreed
  design makes it an opt-in tool like the poster; the dry run hints at it when
  the switch is on (S9). Brought to the owner in S14.2.
- **Boundary:** Grimoire stays independent of the pact. No Grimoire file
  changes, and signet depends on nothing in Grimoire. GRIM-68, GRIM-70 and
  GRIM-88 are already closed and linked to PACT-165 (the owner's "link it to
  the three grimoire issues and close them too" is done).

<!-- toc -->

- [S1 The shared key store](#s1-the-shared-key-store)
- [S2 Installing the key store](#s2-installing-the-key-store)
- [S3 signet: what it is](#s3-signet-what-it-is)
- [S4 The token, the session and setup](#s4-the-token-the-session-and-setup)
- [S5 run: using a secret](#s5-run-using-a-secret)
- [S6 list, status, forget and help](#s6-list-status-forget-and-help)
- [S7 The use log](#s7-the-use-log)
- [S8 The pact's text, guard and docs](#s8-the-pacts-text-guard-and-docs)
- [S9 Switching it on](#s9-switching-it-on)
- [S10 Tests](#s10-tests)
- [S11 Acceptance claims](#s11-acceptance-claims)
- [S12 Tickets, route and boundaries](#s12-tickets-route-and-boundaries)
- [S13 Rollback](#s13-rollback)
- [S14 What needs the owner](#s14-what-needs-the-owner)
- [S15 Left open](#s15-left-open)

<!-- /toc -->

## S1 The shared key store

1. **`pact/tools/keystore.mjs` holds the store,** lifted from `gh-app.mjs` as
   PACT-37 leaves it: 0024's S1 interface
   `{ kind, read(target), write(target, bytes), delete(target), list(prefix) }`,
   its four backends (S2) and their selection (S3.1, S3.2), with the run
   helper and cleaned environment the backends need. Its refusals keep their
   ids (`store`, `platform`, `store/none`, `store/file`).
2. **It is a module, not a tool.** It exports `makeStore(io, { namespace })`
   and the constants the tests need. It has no `main`, reads no arguments and
   does nothing on import, so `node keystore.mjs` does nothing. No mode of any
   tool reads a value out of it for the caller. A process running as the
   owner can still import it and read any target: that is a speed bump
   (S8.3), not a control.
3. **Each caller has a namespace,** `gh-app` or `signet`. Every target must
   start with `the-pact/<namespace>/`; any other refuses `store` before a
   backend runs. `list(prefix)` takes only prefixes inside the namespace.
4. **gh-app's targets, items and folder don't change.** Its targets stay
   `the-pact/gh-app/...`, its Secret Service attributes and Keychain account
   stay `the-pact`, and its file folder stays
   `~/.local/share/the-pact-gh-app/`. A key stored before the lift reads
   after it with no migration. Any other namespace keeps its Secret Service
   items under `pact-store=the-pact-<namespace>`, so one tool's `list`
   decrypts no other tool's items; signet's are cleared by hand with
   `secret-tool clear pact-store the-pact-signet`.
5. **The file backend's folder is per namespace:**
   `~/.local/share/the-pact-<namespace>/`, chosen as 0024 S3.2 says, per
   tool. `--store file` is each tool's own setup option. The words of
   `store/none` and `store/file` name the caller's own folder and tool, so
   gh-app's stay as 0024 writes them.
6. **gh-app imports it** (`import ... from './keystore.mjs'`) and loses its own
   store section. Its behaviour, modes and words are unchanged. Its tests
   import the store's pieces from `keystore.mjs`.

## S2 Installing the key store

1. **The install copies `keystore.mjs`** to `~/.pact/tools/keystore.mjs`
   whenever a tool that needs it is installed: `gh-app` (the agent-identity
   switch) or `signet` (the tools list). With neither, the install removes it.
   A module list in `gate/install-core.mjs` (and its copy in `gate/shared.mjs`)
   names each module and the tools that need it:
   `{ keystore: ['gh-app', 'signet'] }`.
2. **It is never a tools-list name.** `tools: ["keystore"]` refuses
   `config-tools` through the existing unknown-name check, so the module
   needs nothing in `gate/render-core.mjs`. (signet's rules part does: S8.1.)
3. **Seam A takes `pact/tools/keystore.mjs`** as a module file: its
   `tool-file-name` check accepts a name on the module list as well as the
   tools list, and records a module in a `modules` list of its own, never in
   `tools`.
4. **Scriptorium's tool list doesn't show it.** Its `OPT_TOOLS` gains `signet`
   only.

## S3 signet: what it is

1. **`pact/tools/signet.mjs`, an opt-in tool,** on when the configuration's
   `tools` list names `signet`. It runs Proton Pass's CLI, `pass-cli`, as one
   provider's agent identity, with that identity's access token kept in the key
   store (namespace `signet`). It runs where the key store runs: Windows,
   macOS and Linux, WSL included.
2. **Providers** are `claude`, `codex` and `antigravity`, as in `gh-app`.
   Every mode but `help` and the internal `--child` entry (S4.6) takes
   `--provider`; any other value refuses `provider`. Each provider has its own
   Proton Pass agent and access token (target `the-pact/signet/<provider>/token`)
   and its own session folder. The caller names the provider, and nothing
   checks it, so any session can use any provider's grant (S4.1).
3. **A closed command set.** The modes are `setup`, `run`, `list`, `status`,
   `forget` and `help`. Each runs only the `pass-cli` calls this spec names,
   with options signet builds. No caller word reaches `pass-cli` as an option,
   except a vault name for `list` and the checked references of `run` (S5.2).
   There is no pass-through. No signet call runs `item view` (or its aliases),
   `item totp`, `totp`, `inject`, `export`, `agent`, `personal-access-token`,
   `item create`, `item update`, `item trash`, `login --pat`, `--show-secrets`
   or `--no-masking`. So no caller, the owner included, gets a value or the
   token printed by signet.
4. **Its data folder** is `the-pact-signet-data`, under `AppData\Local` on
   Windows and `.local/share` on macOS and Linux, both under the home folder
   the account record names (`os.userInfo().homedir`). signet never reads
   `HOME`, `USERPROFILE`, `LOCALAPPDATA` or `XDG_DATA_HOME` to find it, so a
   caller's environment can't point signet at a folder it planted. The key
   store's file folder for the `signet` namespace is found the same way. It
   is outside `~/.pact`, which sessions read as
   routine, as 0024 S2.4 reasons. It holds `pass-cli.json` (S4.2), one
   `<provider>/session/` folder per provider, `<provider>/login.lock` while a
   login runs (S4.4), and `uses.jsonl` (S7). Folders are made with mode `0700`
   where the platform has modes.
5. **pass-cli runs by its pinned absolute path,** never by bare name: setup
   records it (S4.2), and every later call reads it from `pass-cli.json`. A
   pinned path that is gone refuses `pass-cli/missing` ("run setup again").
   A program named `pass-cli` in a working folder can't stand in for it.
   Setup also keeps the path and the file's SHA-256 in the key store (target
   `the-pact/signet/pass-cli`). Right before a login, the one spawn that gets
   the token, signet checks that `pass-cli.json`'s path equals the stored one,
   that its base name is the one S4.2 allows, and that the file's
   SHA-256 equals the stored one; any difference refuses `pass-cli/changed`
   ("pass-cli changed since setup: if you upgraded it, run setup again; if you did not, reinstall it from Proton first"). A `pass-cli` upgrade
   needs setup again; a `pass-cli` that changed with no upgrade may have
   been swapped, so it is reinstalled before setup pins it again.
6. **Each `pass-cli` call's environment** is built by signet:
   - **Every call** sets `PASS_LOG_LEVEL=error`, `PROTON_PASS_KEY_PROVIDER=keyring`
     and `PROTON_PASS_SESSION_DIR` to the provider's session folder, and
     `PROTON_PASS_AGENT_REASON` where S5.1 says. The token goes into one
     call's environment only (S4.4).
   - **`--version`, `info`, `login`, `logout` and `list`** get an allow-list
     environment besides: `PATH`, the temp variables, `SystemRoot`,
     `XDG_RUNTIME_DIR`, `DBUS_SESSION_BUS_ADDRESS` and the locale variables;
     and `HOME`, `USERPROFILE`, `APPDATA` and `LOCALAPPDATA` set from the
     account's home folder (S3.4), never the caller's. Nothing else.
   - **`run`** gets the cleaned caller environment, since the command needs
     it, with these removed, any case: every `PROTON_PASS_*` variable;
     `PASS_LOG_LEVEL`, `RUST_LOG` and `RUST_BACKTRACE`; `HTTP_PROXY`,
     `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`, `SSL_CERT_FILE`, `SSL_CERT_DIR` and
     `SSLKEYLOGFILE`. A variable whose value holds `pass://` (any case) refuses
     `secret/env` before any spawn, since `pass-cli run` resolves references
     it finds in its environment, and such a reference would skip S5.2's
     checks and the log. The same refusal holds for the reason (S5.1) and
     every word of the command (S5.5).
7. **Each call runs** with a fresh empty folder as its working folder and no
   shell. `--version`, `info`, `login`, `logout` and `list` have a time limit
   (60 seconds); `run` has none, since it lasts as long as the command.
   Every `pass-cli` call's own output is discarded, except `list`'s JSON
   (S6.1), `--version`'s parsed version number, and what `run` prints:
   during `run`, the command's output and `pass-cli`'s own error lines (a
   reference that doesn't resolve, an expired session) share the same
   streams and reach the caller. C12 records what those lines hold.
8. **Refusals** print `signet: <words>` on stderr from a fixed table, as
   `gh-app` does, and never carry `pass-cli`'s own output. `run` exits `125`
   on its own refusal; the `signet:` line is what marks a refusal, since a
   command may exit `125` too. The other modes exit `2` for `usage`, `mode`
   and `provider`, else `1`. Every value signet reads from the store is added
   to a withheld set; a line holding one prints as `(withheld)`.

## S4 The token, the session and setup

1. **The owner makes each provider's agent identity** in their own Proton Pass
   account, with `pass-cli agent create <name> --expiration <period> --vault <vault>`
   or the app, and grants it only the vaults or items it needs, as `viewer`.
   Since the provider is self-declared (S3.2), what any session can reach is
   the union of every provider's grant. `docs/signet.md` says how, and when:
   one provider before the owner's run (C12), the others before each is used.
2. **`setup --provider <p> [--store file] [--pass-cli <path>]`** is the owner's
   to run in their own terminal:
   - It refuses `cloud` first when `CLAUDE_CODE_REMOTE` is set to any
     non-empty value, before any store call, spawn or file read: a cloud
     session keeps no token.
   - It refuses `tty` unless standard input and standard error are terminals,
     then reads the token with echo off. The token never comes from an
     argument, a file or the environment. A session with a pseudo-terminal
     passes this check, so it is a speed bump; the guard adds one more
     (S8.3).
   - It checks the token's shape, `pst_<token>::<key>`: each part non-empty,
     printable ASCII with no whitespace. Else it refuses `token/shape`.
   - It resolves `pass-cli`: `--pass-cli` must be an absolute path; otherwise
     it searches `PATH` (with `PATHEXT` on Windows), never the working folder.
     The file's base name must be `pass-cli`, or `pass-cli.exe` on Windows
     (an extensionless path there runs another file than the one hashed), and
     on Windows the `PATHEXT` names are tried before the bare name. A path
     inside the working folder refuses `pass-cli/here`, since a project tool
     can put a clone's folder on `PATH`. It runs `<path> --version`, prints
     the path and version it found before it asks for the token, and writes
     them to `pass-cli.json`. Not found refuses `pass-cli/missing`; another
     base name refuses `pass-cli/name`.
   - It writes the token and the pin (S3.5) to the store, logs in (S4.4) and
     runs `info` (exit status only). On success it prints `signet: <provider> ready`. On any
     failure it deletes the token and the session folder it made, and
     refuses `login`.
3. **Setup on a provider that already has a token** replaces it, after the
   same checks, and logs the old session out first.
4. **The session.** `pass-cli` keeps a session in the provider's session
   folder, its key in the OS keyring (`PROTON_PASS_KEY_PROVIDER=keyring`); an
   agent session lasts about two hours. Before `run` or `list`, signet runs
   `pass-cli info`. A non-zero exit leads to one login, under
   `<provider>/login.lock` (created exclusively; another signet waits up to
   60 seconds for it, then runs `info` again; a lock older than 120 seconds is
   stale and removed). The login is `pass-cli login`, with the token in
   `PROTON_PASS_PERSONAL_ACCESS_TOKEN` in that one call's environment, never
   as `--pat` (a process list shows arguments), standard input closed and a
   60-second limit, so it never waits on a web login. The pin check (S3.5)
   runs right before it. An OS keyring that doesn't answer fails the login,
   and signet never falls back to `PROTON_PASS_KEY_PROVIDER=fs`, which would
   put the session key beside the session data. Then `info` again;
   still failing refuses `login`: "the agent identity can't log in; its token
   may have expired: renew it in Proton Pass and run setup again".
5. **The token reaches no other process from signet.** No call but that login
   gets it, and signet holds it only for that call. A moved home or app-data
   variable can't send it to a planted program (S3.4, S3.5). This holds
   against a session's mistake and the plain routes of a steered session. It
   doesn't hold against a process running as the owner, which can read the
   store, nor against a session that starts signet's own node with a preload
   (`--import`, `--require`, `NODE_OPTIONS`) and reads the login's
   environment from inside signet's process: nothing in the process can stop
   that (S8.4). Node's own debug output would print the login's
   environment, so signet refuses to run while `NODE_DEBUG` is set (spec
   0034 S4.3).
6. **The child gets neither the token nor the session variable (GRIM-70).**
   `run`'s `pass-cli run` call carries no token, since the session is already
   open. Its child is signet's own shim, started by `process.execPath`:
   `<process.execPath> <signet.mjs> --child <working folder> -- <command...>`.
   The shim deletes every `PROTON_PASS_*` variable, any case, sets
   `PROTON_PASS_SESSION_DIR` to an empty folder of its own (so a `pass-cli`
   the command starts finds no session, neither the agent's nor the owner's
   default one), moves to the caller's working folder and starts the command.
   The session folder itself stays on disk while the command runs, at a fixed
   path, so the command can still use it if it looks for it (S8.4). `--child`
   is not in the help, takes no `--provider`, and does nothing but that.

## S5 run: using a secret

`signet run --provider <p> --reason "<text>" --secret NAME=pass://<vault>/<item>/<field> [--secret ...] -- <command> [args...]`

1. **A reason on every use.** `--reason` is required: one line, printable,
   1 to 300 characters (Proton Pass's limit). signet sets it as
   `PROTON_PASS_AGENT_REASON` on every `pass-cli` call of the run, `info` and
   `login` included. A missing or bad reason, or one holding `pass://` (any
   case), refuses `reason` before any spawn.
   It leaves the machine, so the help says to write it in the session's own
   words as `<issue or session>: <what for>`, never outside text, and with no
   secret or reference in it.
2. **Secrets by reference only.** At least one `--secret`. `NAME` matches
   `[A-Z_][A-Z0-9_]*` and doesn't start with `PROTON_PASS_`, `NODE_`, `LD_` or
   `DYLD_` (those would configure the shim's own node); a name given twice
   refuses. The reference is `pass://` and three non-empty parts split by `/`;
   a part may hold spaces, never a control character, quote, `$`, backtick,
   backslash, `=` or `#`, and never starts with `-`. Anything else refuses
   `secret`. No value ever goes in: signet has no option that takes one.
3. **signet writes the env file itself,** with a random name, in a fresh
   folder of its own under the system temp folder (mode `0700`, file `0600`
   where the platform has modes), holding the references only. It deletes the
   file and folder when the run ends, whatever the result, and on `SIGINT`,
   `SIGTERM` and `SIGHUP`. On Windows, Ctrl+C reaches signet as `SIGINT` and
   is handled the same way; a closed console or a killed process can't be
   caught there. A signet killed outright, on any platform, can leave the
   folder behind; it holds references only.
4. **The `pass-cli` call** is exactly
   `<pinned path> run --env-file <file> -- <process.execPath> <signet.mjs> --child <working folder> -- <command...>`.
5. **The command** is every word after signet's own `--`, at least one. Its
   first word, if it holds no path separator, is resolved on `PATH` (with
   `PATHEXT` on Windows), never in the working folder, before anything runs;
   not found refuses `command`. A program whose base name is `pass-cli` or
   `pass-cli.exe` refuses `command`, and so does a command word holding
   `pass://` (any case), since a reference there would skip S5.2's checks and
   could put a value on a command line other processes can see. The shim starts the resolved program with
   no shell, in the caller's working folder, with standard streams passed
   through, and passes `SIGINT`, `SIGTERM` and `SIGHUP` on to it. To run a
   shell line, the caller names the shell (`pwsh -NoProfile -Command ...`,
   `sh -c ...`). A program that can't start without a shell (on Windows, a
   `.cmd` or `.bat`) refuses `command`, with that hint.
6. **`pass-cli` masks the values** in the command's standard output and error,
   since signet never passes `--no-masking`. Its limits are said in the help
   and `docs/signet.md`, not fixed here: a value encoded, sliced or written to
   a file; a value put on the command's own arguments or sent over a network;
   short values. The help says to let the program read the secret from its
   environment and use it itself, and never to copy the value into another
   command's arguments, a file, or a request the session writes.
7. **Exit status** is the command's. signet's own refusals exit `125` (S3.8).

## S6 list, status, forget and help

1. **`list --provider <p> --reason "<text>" [--vault <name>]`** runs
   `pass-cli vault list --output json`, or `pass-cli item list --vault-name <name> --output json`
   with `--vault`, after the session check. It prints vault names, or item
   titles with their ids, and nothing else from the JSON. Each printed name
   passes through the install's `formatPlain` replacement (control, format
   and line or paragraph separator characters become `?`), since in a shared
   vault someone else wrote it. Output that doesn't
   parse as the expected shape is withheld, with one line saying so. The
   vault name follows S5.2's rule for a part, so it never starts with `-`.
2. **`status --provider <p>`** prints, never a value:
   `token: present|absent`, `store: <kind>`,
   `pass-cli: <pinned path> <version>|missing`, `session: open|closed` (from
   `info`'s exit status, asked only while the token is present, since an
   `info` with no session makes `pass-cli` create the session folder again;
   its output is discarded, since it can carry account details) and
   `log: <path>`. `docs/signet.md` says to check the pinned path.
3. **`forget --provider <p>`** runs `pass-cli logout --force` with the
   provider's session folder, deletes that folder, deletes `pass-cli`'s own
   keyring entry for it, and deletes the token from the store. Each step runs though one before it failed; it says which
   failed. It never touches the use log or Proton Pass's record of the agent:
   revoking the agent is the owner's step in their own account. C12 found
   (`pass-cli` 2.7.1, Windows) one keyring entry per session folder, which
   `logout` leaves: the generic credential
   `cli-local-key:<sha256 of the .session folder's canonical \\?\ path>.ProtonPassCLI`,
   tied to that folder and shared with no other login. `forget` names it
   before the folder goes and deletes it after, through the key store's one
   delete outside a namespace: that exact shape, on Windows only. On macOS
   and Linux its form is unrecorded, so `forget` leaves it and
   `docs/signet.md` says so.
4. **`help`** prints the modes, then the rules for an agent: set a reason in
   your own words; reference, never value; use a secret only for the task the
   owner asked for, in a command run on this machine; never put a value in
   chat, a file in a repo, an issue, a pull request, a URL or a web form; on a
   refusal, say so in one line and ask the owner, never work around it.

## S7 The use log

1. **Before each `run` and `list`,** signet appends one JSON line to
   `uses.jsonl` in its data folder, in a single write: the time, the provider,
   the reason, the mode, and for `run` the secret names, their references and
   the command's first word as a base name. Never a value, an argument or the
   token. A failed append refuses `log` before any spawn.
2. **What it is for:** Proton Pass records the reason for `item view` and
   edits in `pass-cli agent monitor`, and C12 found it records a `run` as an
   `ItemRead` with signet's reason. The log gives the owner every use made through signet.
   It is a record against mistakes: a session can edit it, and a use that
   skips signet never reaches it. `docs/signet.md` names `agent monitor` as
   the record a session can't edit. The log is kept until the owner prunes it.

## S8 The pact's text, guard and docs

1. **A rules part for signet:** an empty marked part in `pact/rules.md`, and
   a `TOOL_PARTS` row in `gate/render-core.mjs` with its mark and this
   template (signet is not added to `TOOLS_WITHOUT_PART`; with no row the
   render fails). That row and its mark in `OPEN_MARKS` are the only change to
   `render-core.mjs`. One
   bullet:

   > **Secrets through signet.** When a task needs a secret I keep in my
   > password manager, run `node ~/.pact/tools/signet.mjs help` (PowerShell:
   > `node "$HOME/.pact/tools/signet.mjs" help`) and reach it only through
   > signet's `run`. Never ask me to paste one, and never print, post or store
   > a value.

   Its row in `docs/rule-reasons.md`: no other guardrail tells a session that
   signet exists, or keeps it from asking for a pasted secret; the guard stops
   only a direct `pass-cli` call.
2. **`docs/signet.md`,** a new agent-facing doc named in `AGENTS.md`'s list:
   what signet does (it fetches from Proton Pass, off the machine, and holds
   an identity per provider, so turning it on is never an easy ask); the
   owner's setup (S4.1, S4.2) and when; the modes; masking's limits; the use
   log and `agent monitor`; a leaked token (revoke or renew the agent in
   Proton Pass first, then `forget` and `setup`); and moving from a personal
   wrapper: the old wrapper, its skill and its stored tokens are the owner's to
   remove. It says never to log in to `pass-cli` as yourself on a machine
   where sessions run, or, if you do, to keep that session's folder away from
   the default one; and that a harness-level `PROTON_PASS_SESSION_DIR` pointing
   at an empty folder does no harm, since signet sets its own. It says to
   grant agents no vault other Proton users write, since `list` brings those
   names into a session (S14.10); that an OS keyring that doesn't answer
   (headless Linux, WSL) makes login fail, with no fallback; and that a
   `pass-cli` upgrade needs setup again (S3.5).
3. **Guard rules,** in `GUARD_RULES`, each with the switch it hangs on:
   - `signet`: deny words `pass-cli` and `pass-cli.exe` (a session runs
     `pass-cli` only through signet);
   - `signet`: a contains rule on `PROTON_PASS_PERSONAL_ACCESS_TOKEN`;
   - `signet`: a contains rule on `the-pact-signet`, which covers the session
     folder and, with `--store file`, the token folder;
   - `signet`: a contains rule on `signet.mjs setup`, one word list with the
     two adjacent, since setup is the owner's to run in their own terminal (a
     reason or command that merely holds the word `setup` passes);
   - `signet` and `agent-identity`, one rule each: a contains rule on `.pact`
     then `keystore.mjs`, the installed module, which leaves this repo's own
     `pact/tools/keystore.mjs` alone.

   **Wiring:** `gate/install-run.mjs` adds `signet` to the switches it renders
   guard rules and hooks for, so `rules.json` carries them and the shared guard
   is wired into Codex and Antigravity with signet on alone. Claude Code gets
   them as permission deny rules through a deny plan generalised from the
   cleaner's to every switch, each switch's rules recorded under their own key
   so turning one switch off removes only its rules. The cleaner's record keys
   stay `cleanerDeny` and `cleanerAsk`, read and written as now, so an install
   made before this change re-applies with no duplicate and no orphaned rule;
   signet's are `signetDeny` (and `signetAsk` should it ever have one), and
   agent-identity's key store rule is `identityDeny`.

   The attacker each names: a steered session (`Text steers a session`), and a
   session's mistake. They are a speed bump: a quoted program name, a nested
   shell, an editor tool or an unguarded harness goes around them (ADR 0175).
   The `the-pact-signet` rule also stops a shell command in this repo that
   names that folder; sessions here use the search tool instead.
4. **The threat model:**
   - under `Scope`'s external providers, Proton Pass as the password manager
     the owner chose, excluded like Anthropic, with what it keeps: each use's
     reason and references in the agent monitor, and the agent identity, in
     the owner's own account by design; `pass-cli`'s telemetry is not
     documented;
   - under `Text steers a session`, a widening: once signet is on, a steered
     session can put any secret in the union of the agent grants into a
     command it writes and send it anywhere; masking catches accidents only;
     the session folder is a live credential for about two hours that any
     process running as the owner can use, past signet's log; and a session
     that preloads code into signet's own node (S4.5) can take an agent token
     itself, usable off the machine until it expires, past signet's log;
   - the `Key at rest` entry gains the agent tokens, kept as 0024 keeps the
     app key, and the session folders, whose key `pass-cli` keeps in the OS
     keyring; with the accident-only line gh-app's key carries: any process
     running as the owner can read them, can rewrite `uses.jsonl`, and can
     rewrite the pin in the store along with `pass-cli.json`;
   - under `Text into a session`, if the owner takes that side of S14.10:
     vault names and item titles written by a shared vault's other members,
     which `list` prints.
5. **Install and reference:** `signet` joins `PACT_TOOLS` (both copies), with a
   `TOOL_WARNS` line: " and runs Proton Pass's CLI as each provider's agent
   identity, with its access token in the platform's secret store, or a file you chose on Linux; it fetches
   secrets from Proton Pass into one command at a time and sends each use's
   reason, and which items it used, there. Its deny rules on direct pass-cli use are a speed bump, not a
   gate." `docs/install.md`'s Tools block, `docs/reference.md`'s tool rows and
   a `docs/agent-identity.md` pointer follow.
6. **Generated files and the log:** `node builder/default-config.mjs`,
   `node docs/toc.mjs` for docs whose headings change, a dated log (the rules
   file and the gate change), and this spec's line in `docs/spec/README.md`.

## S9 Switching it on

1. **signet is on only when `tools` names it.** The agent-identity switch
   doesn't turn it on.
2. **With the switch on and signet not listed,** the dry run prints one
   `INFO` line: "signet, the agent's password-manager tool, is off: add
   `signet` to tools to turn it on (docs/signet.md)".

## S10 Tests

1. **The key store:** `gh-app.test.mjs` passes with its imports moved to
   `keystore.mjs` and nothing else changed. New cases: a target outside the
   namespace refuses `store` before any spawn; `list` with an outside prefix
   refuses; importing the module spawns nothing and writes nothing.
2. **The install,** in `tools-install.test.mjs`:
   - T1: `keystore.mjs` is in the copy set exactly when `gh-app` is (the only
     tool needing it then), seam A records it under `modules`, and
     `tools: ["keystore"]` refuses `config-tools`;
   - T2: `keystore.mjs` is copied with `signet` alone, and the `signet` WARN
     line prints;
   - T3: the S9.2 `INFO` line, and a dry run with `signet` as the only switch
     renders its guard rules into `rules.json`, wires the hook into a
     Codex-style harness, and adds its deny rules to Claude Code's settings
     under their own record key; an apply over an install with the cleaner's
     rules recorded under `cleanerDeny` leaves no duplicate and no orphaned
     rule, and turning signet off removes only signet's.

   `builder-page.test.mjs` keeps `PACT_TOOLS` equal to `OPT_TOOLS` with the
   module left out.
3. **signet,** in `signet.test.mjs` with a world like `gh-app-world.mjs`: a
   fake store and a fake `spawn` that answers as `pass-cli` does. Cases:
   - the `run` spawn's arguments equal S5.4's, with `process.execPath` as the
     shim's interpreter and the pinned path as the program;
   - the token is in no spawn's arguments, in the environment of exactly one
     spawn (the login), and in neither the `pass-cli run` spawn's environment
     nor the shim's;
   - no spawn's arguments ever hold `--no-masking`, `--show-secrets`, `--pat`,
     `view`, `totp`, `inject`, `export`, `agent` or `personal-access-token`;
   - every spawn runs the pinned path, never a bare name; a missing pin
     refuses `pass-cli/missing`; a pin whose base name isn't `pass-cli`
     refuses `pass-cli/name` at setup;
   - every spawn's environment holds `PASS_LOG_LEVEL=error` and
     `PROTON_PASS_KEY_PROVIDER=keyring`; a caller's `PASS_LOG_LEVEL`,
     `RUST_LOG`, proxy, TLS and `PROTON_PASS_*` variables (mixed case among
     them) are absent; `info` and `login` get only the allow-list;
   - a caller variable holding `pass://` refuses `secret/env` before any spawn;
     so do a reason holding `PASS://` (refuses `reason`) and a command word
     holding `pass://` (refuses `command`);
   - the data folder: with `HOME`, `USERPROFILE`, `LOCALAPPDATA` and
     `XDG_DATA_HOME` pointed at another folder holding a planted
     `pass-cli.json`, signet still uses the account's folder, and no spawn
     runs the planted path; `info` and `login` get the account's home
     variables, not the caller's;
   - the pin: a pinned file whose SHA-256 or path differs from the stored pin
     refuses `pass-cli/changed` before the login spawn;
   - a keyring that doesn't answer: the login fails and no spawn sets
     `PROTON_PASS_KEY_PROVIDER` to anything but `keyring`;
   - `run` has no time limit; the other calls have one;
   - reason: missing, over 300 characters, or holding a newline refuses
     `reason` before any spawn;
   - secrets: a bad name, a `PROTON_PASS_` name, a repeated name, each refused
     character and a part starting with `-` refuse `secret`; the env file holds
     the references only, and is gone after a success, a refusal and a command
     that exits non-zero;
   - the command: a bare name resolves on `PATH` and never in the working
     folder; `pass-cli` as the command refuses `command`;
   - setup: no terminal refuses `tty`; `CLAUDE_CODE_REMOTE` refuses `cloud`
     before any store call or spawn; a bad shape refuses `token/shape`; a
     failed login removes the token and the session folder;
   - login: a held lock makes a second signet wait and then find the session
     open; a stale lock is removed;
   - `list` prints only names and titles, with a bidi, zero-width or newline
     character in a title printed as `?`, and withholds output it can't
     parse; a vault name starting with `-` refuses;
   - the use log gets one line per use, with no value, and a failed append
     refuses `log` before any spawn;
   - `run` exits `125` on a refusal and the command's status otherwise.
4. **The shim, for real:** a case runs `node signet.mjs --child` as a child
   process with `PROTON_PASS_PERSONAL_ACCESS_TOKEN`, a mixed-case
   `Proton_Pass_Session_Dir` and `PROTON_PASS_AGENT_REASON` set to dummy
   values, and a probe command that prints the names (never values) of its
   `PROTON_PASS_*` variables and the folder `PROTON_PASS_SESSION_DIR` names.
   Only `PROTON_PASS_SESSION_DIR` appears, naming an empty folder, and the
   probe ran in the folder given. A second case sends the shim `SIGTERM` and
   sees the probe get it (on Linux and macOS). Interrupts on Windows (S5.3)
   are not tested: CI can't send a console Ctrl+C to a child. The env file's
   removal after a refusal and a failed command is tested on every platform
   (S10.3).
5. **The guard:** one bad case for the rule family: with signet on,
   `pass-cli item view --vault-name V --item-title T` is denied by Claude
   Code's rendered permission rules and by `rules.json` through the shared
   guard; with signet off, no signet rule is rendered; and
   `signet.mjs run --reason "PACT-9: setup db" ...` is not denied.
   `guard.test.mjs`'s PACT-116 C5 test, "every guard rule hangs on the
   cleaner", widens to "every guard rule hangs on the cleaner, signet or
   agent identity, and none stops, kills or respawns a session or the
   daemon"; its `ONE` map gains a command for each new rule id.
   `tools.test.mjs`'s list of tools with a part gains `signet`. The QA pair
   reads both changes at Test.
6. **No real `pass-cli` in CI:** it needs a Proton account. The owner's run
   (C12) stands in for it.

## S11 Acceptance claims

- **C1:** gh-app behaves as before on every store after the lift: the same
  targets, items and words; its suite passes with only imports changed.
- **C2:** the key store refuses a target outside the caller's namespace before
  any backend runs, and does nothing on import or when run.
- **C3:** the install copies `keystore.mjs` exactly when `gh-app` or `signet`
  is installed, removes it when neither is, and refuses it on the tools list.
- **C4:** setup takes the token only from a terminal with echo off, refuses in
  a cloud session before anything else, checks its shape, pins `pass-cli`'s
  absolute path by a search that skips the working folder, keeps the pin and
  its SHA-256 in the store, and rolls back on a failed login.
- **C5:** signet puts the token in no process's arguments and in one
  process's environment, the login call's, and only after the pin check
  passes; a caller's home and app-data variables don't move signet's data
  folder; the command `run` starts holds no `PROTON_PASS_*` variable but a
  session folder variable naming an empty folder.
- **C6:** `run` needs a valid reason and references, refuses a `pass://` value
  in its environment, its reason or its command's words, calls `pass-cli` with S5.4's exact arguments, writes and
  always deletes the env file, resolves the command off the working folder,
  runs it with no shell and no time limit in the caller's folder, and exits
  `125` on a refusal, otherwise with the command's status.
- **C7:** no signet mode runs a `pass-cli` call that can print a value or a
  token, or passes a caller word as a `pass-cli` option beyond S3.3's two;
  every call runs with `PASS_LOG_LEVEL=error` and none with a caller's log,
  proxy or TLS variable.
- **C8:** `list`, `status`, `setup`, `forget` and every refusal print no value,
  token, or `info`, `login` or `logout` output; `list` prints names with
  control and format characters replaced.
- **C9:** with signet on, even alone, the guard denies direct `pass-cli` use,
  the token variable, the signet folders, `signet.mjs setup` and the installed
  `keystore.mjs`, in Claude Code and through `rules.json` in Codex and
  Antigravity; with it off, none of those rules is there but the
  `keystore.mjs` rule under agent identity.
- **C10:** every use through signet appends one log line with its reason and
  no value; two logins on one provider don't run at once.
- **C11:** the rules part, `docs/signet.md`, `docs/rule-reasons.md`, the threat
  model, `install.md`, `reference.md`, `agent-identity.md` and `AGENTS.md`
  say what S8 says, and the dry run prints S9.2's line.
- **C12 (the owner's run, S14.7):** on the owner's machine, after the owner
  makes one provider's agent identity and grant: setup for that provider,
  `run` with one real reference into a probe that prints only the value's
  length, `list`, and `forget`. Recorded in the Test record: the reason in
  `uses.jsonl`; whether `agent monitor` shows a reason for `run`; what the
  session folder holds and which OS keyring entries `pass-cli` made, whether
  each is tied to its session folder or shared, and that `forget` leaves
  neither of signet's behind; that `pass-cli`'s stderr stayed quiet; what
  `pass-cli run` prints for one reference that doesn't exist; and whether
  `pass-cli run` resolves a reference placed in a command argument (signet
  refuses one, so this check uses `pass-cli` directly, in the owner's own
  terminal, with a dummy item). Also recorded: whether `item list --output json`
  carries field values (signet prints titles and ids only, but would then hold
  values in memory and drop them); whether `pass-cli login` keeps the access
  token itself in the session folder or keyring; and which config files
  under the home folder `pass-cli` reads.

## S12 Tickets, route and boundaries

- **Route:** the sensitive route, label `auth` (signet logs in to Proton Pass
  as each agent identity and keeps its access token): Thorough, the security
  pair on this spec and on each ticket's diff.
- **Order:** no build starts before PACT-37 merges; then from the new `main`.
- **Three tickets,** each a sub-issue of PACT-165 and its own session, stacked,
  since each changes `gate/install-core.mjs`:

  | Ticket | Builds | Closes |
  | --- | --- | --- |
  | T1 The key store | `keystore.mjs`, gh-app's import, the module list and copy, seam A's `modules`, their tests | C1, C2, C3 (gh-app half) |
  | T2 signet | `signet.mjs`, its tests, `PACT_TOOLS`, the WARN line, `OPT_TOOLS`, the module copy for signet | C3 (signet half), C4–C8, C10 |
  | T3 The pact's text and guard | the rules part and its `TOOL_PARTS` row, rule reasons, guard rules and their wiring for every harness, the PACT-116 C5 test's widening (S10.5), docs, threat model, the `INFO` line, generated files, the dated log | C9, C11 |

  C12 runs on T3's head before the stack merges. A ticket's build is done
  when its claims' tests pass under `athanor run fast` and
  `node typecheck/check.mjs` passes on the host. Its Test evidence is CI's
  `gate`, `gate-macos` and `gate-windows` passing on its reviewed head. A
  ticket that can't pass after two tries is the "Work that won't converge"
  checkpoint, brought to the lead.
- **Files:** `pact/tools/keystore.mjs` (new), `pact/tools/gh-app.mjs`,
  `pact/tools/signet.mjs` (new), `gate/install-core.mjs`, `gate/install-run.mjs`,
  `gate/shared.mjs`, `gate/seam-a-core.mjs`, `builder/scriptorium.html`
  (`OPT_TOOLS`), `pact/rules.md` (the signet part), `gate/tests/gh-app*.mjs`,
  `gate/tests/signet*.mjs` (new), `gate/tests/tools-install.test.mjs`,
  `gate/tests/builder-page.test.mjs`, `gate/render-core.mjs` (signet's
  `TOOL_PARTS` row only), `gate/tests/guard.test.mjs`,
  `gate/tests/tools.test.mjs`, and the docs in S8. Not
  `pact/tools/poster.mjs`, the install pin's shape, `gh-app`'s targets, or any
  Grimoire file.

## S13 Rollback

1. **Before reverting T2 or T3,** run `signet forget --provider <p>` for each
   provider, then take `signet` off the tools list and apply the install,
   which removes `signet.mjs` and its rules (and `keystore.mjs` unless gh-app
   still needs it). Missed that? Delete the data folder, the
   `the-pact/signet/...` items and the keyring entries C12 names by hand, as
   `docs/signet.md` says. Revoking the agents in Proton Pass is the owner's
   own step, needed only if a token may have leaked.
2. **Reverting T1** puts the store back inside `gh-app.mjs` with the same
   targets, so nothing moves.
3. **The owner's personal wrapper** stays untouched until C12 passes; the
   owner retires it after (S14.8).

## S14 What needs the owner

Each comes through the lead, with the session's recommendation. All are
answered at sign-off, before T1 starts: T3's text depends on 3, 4, 5, 6 and
10, and they are cheapest to change before the stack.

1. **No reveal for any caller (S3.3),** where the issue asks for none for
   agent callers. Recommendation: accept. signet is the agent identity's tool;
   the owner reads values with their own login; an agent caller can't be told
   apart by anything a session can't set.
2. **Opt-in only, with a dry-run hint (S9),** rather than on by default with
   the agent-identity switch. Recommendation: accept; it is the agreed "tool
   like the poster", and cheaper to reverse.
3. **The grants (S4.1),** knowing any session can use any provider's grant:
   one Proton Pass agent per provider, `viewer` on only the vaults or items the
   work needs, with an expiry, made before C12 for one provider and before
   first use for the others. Recommendation: the same narrow grant for every
   provider, one month, renewed by the owner; never a vault one provider's
   model context must not see. The expiry is short because a token taken by a
   steered session (S8.4) works until it expires.
4. **Proton Pass in the threat model (S8.4),** placed as an excluded provider
   the owner chose, with what it keeps: every use's reason and references, in
   the owner's own account, by design; its CLI's telemetry is not documented.
   Recommendation: accept. Unlike TypeSafe, excluded only while it keeps
   nothing, Proton keeps this record on purpose, and it is the record the
   owner asked for; the alternative is an accepted class of its own.
5. **The widening of `Text steers a session` (S8.4):** a steered session can
   send any secret in the grants anywhere, and one that preloads code into
   signet's node can take an agent token itself, usable off the machine until
   it expires and past signet's log. Recommendation: accept, bounded by the
   grants and their expiry, rather than an ask rule on `signet.mjs run`, which
   would prompt on each use in Claude Code only and cost the unattended use
   the driver asks for. The plain route to the token (a moved home folder and
   a planted `pass-cli.json`) is closed (S3.4, S3.5).
6. **No withholding hook after each tool call (S15).** A value that gets past
   masking into a transcript reaches the session's model provider, which
   Scope excludes, and a post through `Posts are public`, an accepted class.
   So the hook names no attacker in scope and is left out under "A guard names
   its attacker". Recommendation: accept, and keep it as an open item.
7. **One run by the owner before merge (C12):** it needs a real token, so no
   session can run it. Recommendation: do it, after making one provider's
   agent identity.
8. **Retiring the personal wrapper after C12:** its scripts, its skill and its
   stored tokens. Each is the owner's own step outside the repo.
9. **A log-out after each `run`** would shorten how long a session folder is
   live, at one login per use, and the command could still use the session
   while it runs. Recommendation: don't; the folder stays a live credential
   for about two hours, said in the threat model.
10. **Names others wrote, through `list` (S6.1):** in a vault shared with
    other Proton users, they write the vault and item names `list` prints into
    a session. signet replaces control and format characters, but plain
    words still steer. Either grant agents no vault others write (said in
    `docs/signet.md`), or add those names to `Text into a session`'s Crosses
    list (S8.4). Recommendation: no vault others write; it adds no new
    crossing.

## S15 Left open

- **Whether Proton Pass records a reason for `run`** (S7.2): C12 records it.
- **A withholding hook after each tool call** (GRIM-88's PostToolUse idea,
  S14.6), which would catch a value that got past masking: not built here.
  Trigger: a value seen in a transcript in practice, or the owner's ask.
- **An owner who needs a proxy** to reach Proton Pass: S3.6 strips the proxy
  variables. Trigger: a setup or login that fails behind a proxy; then a
  setup option pins one.
- **Other password managers** (1Password's `op run`, Bitwarden's `bws run`):
  signet is Proton Pass only. Trigger: the owner's ask.
- **A Linear app's key** (PACT-32) as a later key-store namespace.
- **Telling providers apart** (S3.2) by the harness that runs the session:
  each harness's variables can be set by a session, so it would be a speed
  bump only. Trigger: the owner wants per-provider grants to differ.
- **0024's open items** (per-read file checks, a per-app access list) hold
  for every namespace.
- **A preload into signet's node** (S4.5) reads the login's token. Nothing
  in the process stops it; a guard rule on `--import`, `--require` or
  `NODE_OPTIONS` near `signet.mjs` would be a speed bump. Trigger: the owner's
  ask, or a token seen used outside signet in `agent monitor`.
- **Interrupts on Windows** (S5.3) are untested. Trigger: an env-file folder
  found left behind in practice.
- **Whether `pass-cli` reads a config or proxy file** under the home folder:
  signet sets the home variables from the account on every call but `run`,
  so a caller can't move them there; `pass-cli run` keeps the caller's, since
  the command needs them, so a file planted under a moved home could steer the
  call that holds the live session. What such a file could change is
  untested. Trigger: C12 or `pass-cli`'s docs naming one; then `run` gets the
  account's home variables and the shim gives the command back the caller's.
- **Loader variables in the store helpers:** the key store's helper calls
  keep the caller's `LD_*`, `DYLD_*`, `COR_*`, `COMPlus_*` and `DOTNET_*`
  variables and `SystemRoot`, so a steered session that also plants a file
  could forge the pin record the store returns. Anything that can do that
  can read the store itself (the S8.4 widening). T3's threat-model text names
  the route beside S4.5's preload. Trigger: the owner's ask.
