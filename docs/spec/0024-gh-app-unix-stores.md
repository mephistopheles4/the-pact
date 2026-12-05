# Spec: the agent app's key on macOS, Linux and WSL

Status: draft 2, after the Design round's first pass (the spec pair and the
security pair), with their fixes folded in.
PACT-37. A delta on [0012](0012-app-wherever-installed.md) and on the
helper's first spec (#599): `gh-app.mjs` keeps its modes, pin, checks and
token rules; only where the key and the token cache are kept changes, and the
platform check widens from Windows to Windows, macOS and Linux. WSL counts as
Linux. The spec counts once it is on `main`.

- **Business driver:** the owner's ask: the agent app works on Linux and Mac,
  WSL included, and is tested "with just docker" where Docker can run it.
  Where nothing else decides, take the option that is cheaper to reverse.
- **Trade-off: a key at rest against a feature that can't run.** On a Linux
  box with no Secret Service (WSL, a headless server, a container), the helper
  refuses by default. A key file is kept only on a setup that asks for it
  (`--store file`; S3.5), so that risk is the owner's explicit choice, and
  never in a cloud session (S3.7). Lead decision 11, taken on the session's
  recommendation.
- **Trade-off: CI evidence against a network fetch in CI.** CI's Linux job
  installs the Secret Service packages from Ubuntu's mirrors before the suite,
  so the real store is tested on the reviewed head. That adds unpinned
  packages to a job with a read-only token and no secret. The other side is a
  real-store test that runs only under athanor, which is never Test evidence.
- **Trade-off: one interface against the best of each store.** Every backend
  meets the same four calls (S1), so the helper's logic stays one path and a
  later shared module is a lift. No backend uses a feature the others lack,
  such as a per-app access list.

<!-- toc -->

- [S1 The store interface](#s1-the-store-interface)
- [S2 The backends](#s2-the-backends)
- [S3 Choosing the store, and setup](#s3-choosing-the-store-and-setup)
- [S4 The modes](#s4-the-modes)
- [S5 Install, docs and threat model](#s5-install-docs-and-threat-model)
- [S6 Tests](#s6-tests)
- [S7 Acceptance claims](#s7-acceptance-claims)
- [S8 Ticket, route and boundaries](#s8-ticket-route-and-boundaries)
- [S9 Rollback](#s9-rollback)
- [S10 Left open](#s10-left-open)
- [S11 What needs the owner](#s11-what-needs-the-owner)

<!-- /toc -->

## S1 The store interface

1. **One section of `gh-app.mjs` holds the store.** A store is an object
   `{ kind, read(target), write(target, bytes), delete(target), list(prefix) }`:
   - `kind` is `credential-manager`, `keychain`, `secret-service` or `file`.
   - `read` returns a `Buffer`, or `null` when nothing is stored there.
   - `write` stores the bytes, replacing what was there.
   - `delete` succeeds when nothing is stored there.
   - `list` returns the targets that start with `prefix`.
   - Any failure that isn't "nothing stored" refuses `store`. No call prints,
     and no refusal carries, a store's own output.
2. **Targets are unchanged:** `the-pact/gh-app/<provider>/key` and
   `the-pact/gh-app/<provider>/token/<owner>/<name>/<set>`. Every target is
   ASCII from `[A-Za-z0-9._/-]`; a backend refuses `store` on any other.
3. **Bytes go in as base64 text** in every backend but Credential Manager,
   which keeps its blob as today. Base64 keeps newlines and binary out of
   pipes and parsers.
4. **`makeCredStore(io)` picks the backend** (S3) and is the only caller of
   each backend's factory. `io.credStore` stays the one seam the tests fake.
   The rest of the helper doesn't know which backend it has, except setup's
   `--store` check and status's `store:` line.
5. **Each backend runs one fixed program by absolute path,** through
   `makeRun` as today (a fresh empty folder, no shell, the cleaned
   environment). The secret travels on standard input or output, never in
   arguments, so no process list shows it.

## S2 The backends

1. **Credential Manager (Windows), unchanged.** The PowerShell script and its
   calls stay as they are; they move behind the interface only.
2. **Keychain (macOS),** through `/usr/bin/security`:
   - `write`: `security -i`, with one command line on standard input:
     `add-generic-password -U -a the-pact -s <target> -w <base64> [<keychain>]`.
     Every word on that line matches `[A-Za-z0-9+/=._-]+`, checked before it is
     sent, so `security`'s own word splitting can't be steered. Exit status in
     `-i` mode doesn't report a failed command, so `write` reads the item back
     and refuses `store` unless it matches.
   - `read`: `find-generic-password -a the-pact -s <target> -w [<keychain>]`.
     Exit 0 gives the base64 on stdout; exit 44 is "nothing stored"; anything
     else refuses `store`.
   - `delete`: `delete-generic-password -a the-pact -s <target> [<keychain>]`;
     exit 0 or 44 succeeds.
   - `list`: `dump-keychain [<keychain>]` without `-d`, so no secret is
     decrypted; the targets are the `"svce"<blob>="..."` values that start with
     the prefix, on items whose `"acct"` is `the-pact`.
   - `<keychain>` is `io.keychain`, a path the tests set to a throwaway
     keychain. A run from the command line never sets it, so the user's
     default keychain is used. No environment variable sets it.
   - A locked login keychain fails the call and refuses `store`.
     `agent-identity.md` says to unlock it (an SSH session needs
     `security unlock-keychain`).
3. **Secret Service (Linux and WSL),** through `/usr/bin/secret-tool`
   (libsecret), with two attributes on each item: `pact-store` set to
   `the-pact`, and `pact-target` set to the target:
   - `write`: `store --label "the-pact <target>" pact-store the-pact pact-target <target>`,
     the base64 on standard input with no newline; then a read-back, as on
     macOS.
   - `read`: `lookup pact-store the-pact pact-target <target>`. Exit 0 with
     base64 on stdout is the bytes. Exit 1 with empty stdout and empty stderr
     is "nothing stored". Anything else refuses `store`; that includes a
     missing program, no session bus, no service, or a locked collection that
     would need a prompt.
   - `delete`: `clear pact-store the-pact pact-target <target>`; exit 0, or
     exit 1 with empty stderr, succeeds.
   - `list`: `search --all pact-store the-pact`, read for its
     `attribute.pact-target = ` lines. The output also holds each item's secret.
     It stays in the process, and each value is added to the run's withheld
     set before anything is printed.
   - The cleaned environment keeps `DBUS_SESSION_BUS_ADDRESS` and
     `XDG_RUNTIME_DIR`, which `secret-tool` needs.
4. **File (Linux and WSL, opt-in only),** in `~/.local/share/the-pact-gh-app/`,
   a fixed path that no environment variable but `HOME` moves. It is outside `~/.pact`,
   which sessions read as routine, so a broad search there never pulls the
   key into a session's context. `agent-identity.md` says sessions have no
   reason to read this folder, and that nothing stops one that does, and that
   `HOME` places it, so it belongs on a local disk only.
   - The folder is made with mode `0700`. Each entry is one file named by the
     SHA-256 hex of its target, made with mode `0600`, holding
     `{"target": ..., "data": <base64>}`.
   - `write` creates a sibling temp file `<hex>.<random>.tmp` with
     `O_CREAT | O_EXCL` and mode `0600`, writes it, syncs it and renames it
     over the entry. If the write fails, it removes the temp file.
   - `read` refuses `store` when the file isn't that JSON shape, or its
     `target` differs from the one asked for.
   - **No per-read owner, mode or link checks.** The threat model puts other
     local accounts and the key at rest on the machine, out of scope, so such
     a check names no attacker in scope, and the rules leave it out. It is
     noted in S10 as an accepted-risk candidate. Lead decision 11 asked for
     it; the owner can ask for it again.
   - `list` reads every entry's `target`.
   - `delete` removes the entry; "not there" succeeds.

## S3 Choosing the store, and setup

1. **Windows** uses Credential Manager. **macOS** uses the Keychain. Other
   platforms refuse `platform`, whose words become "this helper runs on
   Windows, macOS and Linux only".
2. **Linux** uses the file store when `~/.local/share/the-pact-gh-app` exists (by
   `lstat`, whatever it is; a file or link there makes every call refuse
   `store`). Otherwise it uses the Secret Service. The folder's presence is
   the owner's choice, made by setup; nothing else creates it.
3. **`setup --store file`** is accepted on Linux only; elsewhere it refuses
   `usage`. It creates the folder with mode `0700` (and `~/.local/share` if
   missing). It does this after setup's checks pass and before the key write,
   and the same rollback as the key puts it back (removing the folder if
   setup made it).
4. **Setup on Linux without `--store file` and with no folder probes the
   Secret Service first.** It reads the provider's key target before any
   network call, `gh` call or file read. A `store` refusal there becomes
   `store/none`: "no secret store answers here: start a Secret Service (such
   as gnome-keyring), or run setup with --store file to keep the key in a file
   only you can read".
5. **Setup on Linux without `--store file` while the folder exists refuses
   `store/file`:** "a key folder is in use at ~/.local/share/the-pact-gh-app: run setup
   with --store file to keep the key there, or forget every provider to move
   it". So a key goes into a file only on a setup that asks for it.
6. **Moving between stores** is `forget`, then `setup` with or without
   `--store file`. Setup never copies a key from one store to another.
7. **Setup refuses `cloud` in a cloud session** (`CLAUDE_CODE_REMOTE` set to
   any non-empty value), on every platform and store, before anything else:
   "a cloud session keeps no app key". A cloud sandbox is off the machine,
   and the key is the root of trust, so setup keeps none there, whether in a
   file or in a keyring. The check is against accidents only: a session can
   clear the variable, and another cloud or remote Linux sandbox sets none;
   that residual is open with the owner. The other modes are unchanged there: with no key,
   they refuse `key/missing` as today. Same precedent as `coverage`'s
   `coverage/cloud`.

## S4 The modes

1. **Every mode but git-credential** checks the platform (S3.1) where it now
   checks for Windows. git-credential checks it in the same place it does
   today, and prints nothing on stdout when it refuses.
2. **status** adds one line after `key:`:
   `store: credential-manager|keychain|secret-service|file`. A Secret Service
   that doesn't answer shows `key: absent` and `store: secret-service (not answering)`.
   Status output is read by people and sessions, who count the app on the
   `pin check: pass` line alone (`review.md`, `agent-apps.md`). No tool
   parses it, so a new line breaks no reader.
3. **forget** clears through the store in use. With the file store it also
   removes the store's own leftover `*.tmp` files. It then removes the folder
   if it is empty; otherwise it leaves it and says so ("forget: the key
   folder still holds another provider's entries").
4. **No other mode changes.** The pin, the pin checks, the gitconfig, the
   fallback, the token sets and every refusal word but `platform` stay the
   same. The new words are `store/none`, `store/file` and `cloud`.
5. **The header comment** loses "Windows only" and names the stores.

## S5 Install, docs and threat model

1. **The install already takes the switch on any platform** since PACT-35:
   `identityNodeOk` takes a rooted POSIX path, and the identity cases in
   `tools-install.test.mjs` run on all three of CI's jobs. The `gh-app` WARN
   line in `install-core.mjs` and `docs/install.md` changes "from a key in
   Windows Credential Manager" to "from a key in the platform's secret store,
   or a file you chose on Linux".
2. **`docs/agent-identity.md`** gains a "Where the key is kept" part: each
   platform's store, the program it needs, the Linux packages (Debian and
   Ubuntu: `libsecret-tools` and a running Secret Service such as
   `gnome-keyring`), what WSL and a headless box do (refuse, or
   `--store file`), how to unlock a macOS keychain over SSH, and how to move
   between stores. "A leaked key" and "Retiring an app" name `forget` for each
   store, and the manual removal for each.
3. **The threat model's "Key at rest" entry** says where the key is on each
   platform, and that with `--store file` it sits in clear text in the
   owner's home and its backups. That stays on the machine, as the entry
   already holds while setup runs on the owner's machine: it refuses in a
   Claude Code cloud session (S3.7), against accidents only. Every store lets a process running as the owner read the
   key without a prompt, as Credential Manager does today. No scope or class
   changes.
4. **`docs/reference.md`'s helper line** and **a dated log** for the gate
   change (`docs/log/`), and this spec's line in `docs/spec/README.md`.
5. **`node builder/default-config.mjs`** after the WARN text change, if it
   changes the default configuration, and `node docs/toc.mjs` for the docs
   over 100 lines whose headings change.

## S6 Tests

1. **Fakes everywhere,** in `gh-app.test.mjs` and `gh-app-world.mjs`: each
   backend is tested by a fake `spawn` that answers as the program does, so
   the argument lists, standard input, exit codes and parsing run on all three
   CI jobs. The world's `platform` default stays `win32`; new cases set
   `darwin` and `linux`.
2. **The file store, for real,** on Linux and macOS (it is plain `fs`), in a
   temp home: a malformed entry, an entry holding another target and a file
   where the folder should be each refuse once; a write leaves `0600` in a
   `0700` folder.
3. **The Secret Service, for real,** in `gh-app-store-linux.test.mjs`, on
   Linux only. One `dbus-run-session` runs a child in a temp `HOME` (with
   temp `XDG_DATA_HOME` and `XDG_RUNTIME_DIR`). The child pipes a password to
   `gnome-keyring-daemon --unlock`, then runs
   `gnome-keyring-daemon --start --components=secrets`, and takes the
   variables it prints. It then runs write, read, list, delete and the
   nothing-stored cases. Its first assertion is a successful write, so a
   keyring that didn't start fails the case and never skips it. `--unlock`
   makes the login keyring the default collection, as a run in the athanor
   image showed, so no other step makes one. **The no-keyring case** runs the store with
   `DBUS_SESSION_BUS_ADDRESS` and `DISPLAY` removed from its environment. It
   checks that `read` refuses `store`, and that `main(['setup', ...])` refuses
   `store/none` before any network call or `gh` call. Where the programs are
   missing, the file skips with its reason, unless
   `PACT_KEYRING_TESTS=required`, which fails it.
4. **The images that must run it:** the athanor image
   (`gate/tests/fixtures/linux/Dockerfile`) adds `libsecret-tools`,
   `gnome-keyring` and `dbus` to its `apt-get install` line and sets
   `ENV PACT_KEYRING_TESTS=required`. **CI's `gate` job keeps its rule** that
   no fetched package is on disk while the dry run and the suite run. The
   full tier runs first, as now, with the real Secret Service file skipping.
   Two steps then follow, before the type check:
   - one runs
     `sudo apt-get update && sudo apt-get install -y --no-install-recommends libsecret-tools gnome-keyring dbus`;
   - one runs
     `env -u NODE_OPTIONS node --test gate/tests/gh-app-store-linux.test.mjs`
     with `env: PACT_KEYRING_TESTS: required`.

   `workflow.test.mjs` holds that order, and both steps. The threat model's
   "Code that runs" names the apt step, with its control (apt's signed
   archive, a read-only token, no secret) and its limit: a bad package can
   fake that one file's result only, since the suite and the dry run have
   already run.
5. **The Keychain, for real,** in `gh-app-store-macos.test.mjs`, on macOS
   only: a throwaway keychain is made with a random password in a temp folder,
   unlocked and passed as `io.keychain`. The case runs write, read, list,
   delete and nothing-stored, then deletes that keychain. The written bytes
   are the size of a real 4096-bit PKCS#1 DER key, so the one-line `-i`
   input is tried at full length. It never touches the
   login keychain. On CI's `gate-macos` it runs; elsewhere it skips.
6. **The tests that move:** the "refuses off Windows" cases become "refuses
   on another platform" (`freebsd`), and every case that names Credential
   Manager in its words names the store.

## S7 Acceptance claims

- **C1:** on macOS, setup stores the key in the Keychain and a mint reads it,
  at a real key's size; the secret is never in a spawned program's
  arguments; a failed read-back refuses `store`.
- **C2:** on Linux with a Secret Service, setup stores the key there and a
  mint reads it; the secret is never in arguments; "nothing stored", a
  failure and a missing program are told apart as S2.3 says; no output of
  status, setup or forget holds a secret that `search --all` returned.
- **C3:** on Linux with no Secret Service and no store folder, setup refuses
  `store/none` before any network call, `gh` call or key file read; a mint
  refuses `store`; nothing is written.
- **C4:** `setup --store file` on Linux keeps the key in a `0700` folder as a
  `0600` file, and a mint reads it; an entry that isn't the JSON shape or
  holds another target refuses `store`; `--store file` refuses `usage` on
  Windows and macOS.
- **C5:** with the folder present, Linux uses the file store for every mode;
  without it, the Secret Service; setup without `--store file` refuses
  `store/file` while the folder exists; forget clears the store in use and
  its leftover temp files, removes an empty folder, and says when it leaves
  one.
- **C12:** setup refuses `cloud` when `CLAUDE_CODE_REMOTE` is set, before any
  store call, spawn, network call or file read, on every platform.
- **C6:** status prints the `store:` line for each backend.
- **C7:** Windows behaves as before: the same PowerShell script, targets and
  calls (the existing cases pass unchanged but for the platform words).
- **C8:** another platform refuses `platform`, with the new words, in every
  mode; git-credential prints nothing on stdout.
- **C9:** the real Secret Service and no-keyring cases run in the athanor
  image and in CI's `gate` job, and fail there rather than skip if the
  programs are missing; the real Keychain case runs on `gate-macos`.
- **C10:** the install's dry run with the switch on passes the identity checks
  on Linux and macOS (already backed by `tools-install.test.mjs`; no new test).
- **C11:** `agent-identity.md`, `install.md`, `reference.md` and the threat
  model say what S5 says.

## S8 Ticket, route and boundaries

- **Route:** the sensitive route, label `auth` (the helper holds the app's
  private key and mints tokens): Thorough, the security pair on this spec and
  on the diff.
- **One ticket, PACT-37, built in slices** on one branch. Every slice
  touches `gh-app.mjs`, so none can run beside another.

  | Slice | Builds | Closes |
  | --- | --- | --- |
  | 1 | the interface, with Credential Manager behind it; the platform check | C7, C8 |
  | 2 | the file store, the selection, `--store file`, forget, status, the cloud refusal | C4, C5, C6, C12 |
  | 3 | the Secret Service, `store/none`, the image, the CI step, the real tests | C2, C3, C9 (Linux) |
  | 4 | the Keychain and its real test | C1, C9 (macOS) |
  | 5 | the WARN text, docs, threat model, log, generated files | C10, C11 |

  A slice is done when its claims' tests pass under `athanor run fast` (the
  real Linux store included, from slice 3 on) and `node typecheck/check.mjs`
  passes on the host. The real Keychain case first runs on CI's
  `gate-macos`. If a real-store case can't pass after two tries, that is the
  "Work that won't converge" checkpoint: stop and bring the options to the
  lead.
- **Files:** `pact/tools/gh-app.mjs`; `gate/install-core.mjs` (the WARN
  text only); `gate/tests/gh-app*.mjs` and the two new real-store tests;
  `gate/tests/fixtures/linux/Dockerfile`; `.github/workflows/gate.yml` and
  `gate/tests/workflow.test.mjs`; the docs in S5. Nothing in `pact/guard/`,
  `pact/tools/poster.mjs` or the pin's shape.

## S9 Rollback

Before reverting, run `gh-app.mjs forget --provider <p>` for each provider
on macOS and Linux: an older helper refuses off Windows, so it can't clear
those stores. Missed that? Remove the items by hand:
`security delete-generic-password -a the-pact -s <target>` on macOS,
`secret-tool clear pact-store the-pact` on Linux, or delete
`~/.local/share/the-pact-gh-app/`. Nothing on GitHub changes: the key stays valid
there, and removing the local copy is enough. Windows needs nothing: its
store is unchanged.

## S10 Left open

- **A shared key-store module** for a future Linear app and the owner's
  password-manager wrapper is open with the owner. S1 keeps the store behind
  one interface so a move is a lift.
- **Per-read checks on the key file** (a real folder owned by the uid, no
  group or other bits, no link, one hard link): an accepted-risk candidate
  for the owner, left out by "A guard names its attacker" (S2.4).
- **A per-app access list** (a Keychain item readable only by one program, or
  a Secret Service collection of its own) would narrow which processes read
  the key without a prompt. Each platform does it differently, and a Node
  script has no signed identity to name, so it waits.
- **WSL through Windows Credential Manager** (interop to `powershell.exe`)
  could share one key across both sides. It can't be tested in a Linux
  container, so WSL stays Linux here.

## S11 What needs the owner

Each comes through the lead, with the session's recommendation:

1. **The per-read key-file checks (S10):** leave them out, as the rules say.
   Recommendation: accept that. The threat model puts other local accounts
   out of scope, and leaving them out is the cheaper option to reverse.
2. **The unpinned `apt-get` fetch in CI's `gate` job (S6.4)** widens "What
   you install and CI run", as the type checker's packages did (PACT-153).
   Recommendation: accept. It runs after the dry run and the suite, so a bad
   package can fake only the keyring file's result. The job holds a
   read-only token and no secret, and CI's jobs are the only Test evidence.
3. **One run by the owner before merge,** on a Mac and in WSL: setup (with
   `--store file` in WSL if no keyring runs there), a push and one
   `gh-app.mjs gh` call as the app. Each result goes in the Test record.
   Recommendation: do it. The fakes and store round trips don't reach GitHub,
   and the driver is "works on Linux and Mac". It needs the owner's app key,
   so no session can run it.
