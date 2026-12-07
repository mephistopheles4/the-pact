# Spec: signet's custom providers, each with its own password manager

Status: draft 2, after Design round 1 (the spec pair and the security pair),
with its fixes folded in. PACT-242. A delta on
[0034](0034-signet-1password.md) (signet with 1Password) and
[0026](0026-signet.md) (signet): signet keeps its modes, backends, refusals
and guard. What changes is which names a provider can take, and where a
provider's password manager is decided. The spec counts once it is on `main`.

- **Business driver:** the owner's ask, relayed on the issue: "the provider
  could be a custom provider too ... Why are we forcing it to just be cloud
  codex and anti gravity?" The issue adds a password manager per provider,
  so 1Password and Proton Pass work on one machine at once. Why now: 0034's
  live check (C11) should run on a test provider without clearing Claude's
  Proton Pass key or breaking Claude's Linear login. Where nothing else
  decides, take the option that is cheaper to reverse.
- **Route:** sensitive (auth). signet picks which agent identity's token a
  command runs with, and which password manager it goes to: direct work on
  that surface. Thorough, with the security pair on this spec and on each
  diff; the lead's pick, logged on the issue. The owner hasn't confirmed it
  (S10.1).
- **Decisions behind this spec.** Grilling rounds 1 and 2 (Q1 to Q12) went
  through the lead, who took each recommendation, and took this session's
  pushback on its own leaning for the rule text and the WARN lines (Q8, Q9).
  Each one is cited where it lands.
- **Trade-off: where a provider's manager is kept.** A per-provider map in
  `config.json` would show in the builder, but a session can edit that file,
  so a steered session could switch a provider's manager. The store already
  holds at most one manager's token per provider (0034 S2.2). Reading the
  manager from the store needs no new file and no migration. Only setup
  writes the store through signet; a process running as the owner can still
  write it past the guard's speed bump (`Agents share your OS user`), which
  is harder than editing a settings file and gains no secret (Q1). The builder no longer
  shows which manager each provider uses; `status` does.
- **Trade-off: free names against a registry.** A list of allowed names in
  `config.json` would bound nothing a session can't edit. The bound is that
  only the owner's setup puts a token in the store (Q3). So any well-formed
  name is a provider, and it reaches nothing until the owner sets it up.
- **Trade-off: text that names each provider against text that names
  none.** The rules file and the install's WARN lines are rendered from
  `config.json`, which doesn't say which providers are set up with which
  manager. Naming them would need the install to read signet's key store,
  new reach for gate code into the store of tokens, and the text would go
  stale at each setup or forget, which never re-run the install. So the text
  names both managers and points at `status` (Q8, Q9).
- **Boundary:** linear-app, gh-app, the poster and the guard keep their three
  provider names, which mean harnesses there (Q5). No Grimoire file changes.

<!-- toc -->

- [S1 What exists today](#s1-what-exists-today)
- [S2 Provider names](#s2-provider-names)
- [S3 A provider's manager](#s3-a-providers-manager)
- [S4 The modes](#s4-the-modes)
- [S5 linear-app](#s5-linear-app)
- [S6 The pact's text, install, threat model and docs](#s6-the-pacts-text-install-threat-model-and-docs)
- [S7 Tests](#s7-tests)
- [S8 Acceptance claims](#s8-acceptance-claims)
- [S9 Tickets, route and rollback](#s9-tickets-route-and-rollback)
- [S10 What needs the owner](#s10-what-needs-the-owner)
- [S11 Left open](#s11-left-open)

<!-- /toc -->

## S1 What exists today

1. **Three names.** `pact/tools/signet.mjs` holds
   `PROVIDERS = ['claude', 'codex', 'antigravity']`. `parseArgs` refuses any
   other `--provider` with `provider`. The name goes into:
   - the store targets `the-pact/signet/<p>/token` and
     `the-pact/signet/<p>/1password-token`;
   - the folder `<data>/<p>/`, holding `session/`, `op-config/` and
     `login.lock`;
   - the use log's `provider` field, and nothing else.
2. **One manager for the machine.** `managerOf` reads `password-manager` from
   `~/.pact/config.json` on every run (0034 S2.2). It picks the backend for
   every mode but `forget`, and a value no row has refuses `manager`. A
   session can edit that file, which 0034 S2.2 answered with `manager/other`:
   a provider holds one manager's token at most, so a switch reaches only a
   manager the owner set up for it.
3. **forget's pin cleanup** deletes the 1Password pin once none of the three
   providers holds a 1Password token (`PROVIDERS.every(...)` in `opForget`),
   and the 1Password row's `leftover`, `opPinLeft`, makes the same check
   (`PROVIDERS.some(...)`) to decide whether forget has 1Password work left.
4. **The text follows the setting.** The render fills `__PACT_MANAGER__` in
   signet's rule bullet with the setting's label (`gate/render-core.mjs`); the
   dry run picks signet's and linear-app's WARN lines from `TOOL_WARNS` or its
   1Password table by the setting (`gate/install-core.mjs`'s `toolsBlock`,
   whose `manager` parameter `gate/install-run.mjs` passes); the builder fills
   the same placeholder (`builder/build.mjs`), and the Scriptorium page swaps
   the label in signet's part by the chosen value (`builder/scriptorium.mjs`).
5. **linear-app** has its own `managerOf`, read once per invocation. Its
   reference check, readiness check (`signetReady`: the program line of the
   configured manager), `linear-app.json` reading and words follow it.
   Its providers mean harnesses: it writes each harness's own MCP entry.
6. **`help`** prints the setting's manager's help, `HELP` or `OP_HELP`.

## S2 Provider names

1. **The rule:** 1 to 32 characters, lower-case ASCII letters, digits and
   `-`, starting with a letter and not ending with `-`:
   `^[a-z](?:[a-z0-9-]{0,30}[a-z0-9])?$` (Q2).
   - **Lower case only,** so `Claude` and `claude` can't be two providers on a
     file system that ignores case.
   - **No `.`, `/`, `\` or space,** so a name is one folder and one store
     target part, never a path.
2. **Reserved names refuse `provider`:**
   - `pass-cli` and `op`, the last parts of the pin targets
     (`the-pact/signet/pass-cli`, `the-pact/signet/op`);
   - Windows device names, `con`, `prn`, `aux`, `nul`, `com1` to `com9` and
     `lpt1` to `lpt9`, since the name becomes a folder.
3. **Free names (Q3).** Any name the rule takes is a provider. There is no
   list of them: a provider exists once the owner runs `setup` for it, and
   one with no token refuses `token/missing`, as an unset harness provider
   does today. The three harness names follow the same rule and stay the
   names the rule text and linear-app use.
4. **What bounds a session (Q4).** Any session can name any provider, as now.
   A custom name adds reach only once the owner sets it up, as a harness
   provider does. signet binds no session to a provider: a harness can be told
   only by variables a session sets, so a binding would be a speed bump that
   reads as a gate. The threat model's reach line names custom providers
   (S6.3), and `docs/signet.md` says to `forget` a test provider once its
   check is done.
   - **A session picks its provider,** so it can pick one whose manager
     leaves a wider trail gap: through a 1Password provider, the command can
     read the service-account token from its parent, and no reason leaves the
     machine (0034 S7.4). The mitigation is the owner's grant: a custom
     provider's agent or service account reaches a test-only vault, carries
     an expiry, and is forgotten and revoked once its use is done.
   - ⚑ This is an auth residual, so it goes to the owner (S10.2).
5. **The term (Q6).** `CONTEXT.md` defines it: "**Provider** (signet): the
   name signet keeps an agent identity under: a harness's name, or one the
   owner picks." The flag stays `--provider`.
6. **The refusal.** `provider`'s words become "the provider name is not 1 to
   32 lower-case letters, digits or dashes starting with a letter, or it is
   reserved", and its `NEXT` line "give --provider your harness's name
   (claude, codex or antigravity), or another name only when the owner names
   it for the task; then run again."

## S3 A provider's manager

1. **The store decides (Q1).** A provider's manager is the backend whose
   token target holds a token for it. signet reads every row's token target
   for the provider (`BACKENDS`' `targets.token(p)`):
   - **one token:** that row is the provider's manager;
   - **none:** the provider has no manager. `run` and `list` refuse
     `token/missing`; `status` prints `manager: none` (S4.4);
   - **more than one:** refuses `manager/other` in every mode but `forget`
     and `help`, never picking one (Q11). Only a store written around signet
     can hold both, since setup refuses it;
   - **a read that fails,** any row's, even when another row's read found a
     token: `run` and `list` refuse `store`, failing closed; `status` reports
     it (S4.4).
   - **The cost:** one store read per row where there was one, on each `run`,
     `list` and `status`; accepted, since each read is one store call.
2. **`run`, `list` and `status` read no setting.** `managerOf` is called only
   by `setup` (S4.1), and for refusal words before a provider's manager is
   known (S3.4). `help` reads none (S4.5). So editing `config.json` no longer
   steers a run, and a setting value no row has refuses only `setup`.
3. **No migration.** A provider set up before this change holds the token of
   the manager the setting named then, so it keeps that manager whatever the
   setting says now.
4. **Refusal words.** A refusal raised after the provider's manager is known
   takes that row's words (0034 S2.6). One raised before it (`usage`, `mode`,
   `provider`, `node-debug`, a store failure) takes the words of the
   setting's row, and Proton Pass's when the setting is missing or no row
   has it; reading the setting for words never refuses.
5. **NEXT lines that change,** each held by `refusal-next.test.mjs`:
   - `manager/other`: "NEXT: the owner runs signet.mjs forget --provider
     <p>, then setup --provider <p> --manager <id> in their own terminal."
   - `manager` (now refused by setup alone): "NEXT: pass setup --manager
     proton-pass or 1password, or set settings.password-manager in
     ~/.pact/config.json to one of them, or remove it."
   - `store` keeps "run status", since status no longer refuses `store`
     (S4.4).
6. **What stays per manager,** from 0034 S2.4: each manager's own token
   target, pin, pin file and per-provider folder. Pins stay shared by the
   providers on one manager.

## S4 The modes

1. **setup** takes `--manager proton-pass|1password` (Q1).
   - **Default:** the `password-manager` setting's value, read by `managerOf`;
     a setting no row has refuses `manager`, as now, and `--manager` given
     skips the read.
   - **Any other `--manager` value** refuses `usage`. The value is matched as
     an own key of `BACKENDS` (`Object.hasOwn`), so `constructor` refuses.
   - **`--pass-cli`** stays `--program`'s synonym with Proton Pass and refuses
     `usage` with 1Password, now judged by the manager setup uses.
   - **The other manager's state** for the provider refuses `manager/other`,
     as now (0034 S2.2), whichever way the manager was chosen.
   - **setup stays the owner's:** the terminal check, the cloud refusal and
     the guard's `signet.mjs setup` row hold, so a session can't name a
     manager or make a provider.
   - **The prompt line** names the manager: "paste the <label> token for
     <p>".
2. **run and list** use the provider's manager (S3.1). Its scheme, part rule,
   environment, pin check and calls are 0034's, unchanged. The use log's
   `manager` field is that manager.
3. **forget** clears both managers' state for the provider, as now (0034
   S4.9). Its 1Password pin cleanup changes:
   - **The candidates:** the three harness names, and each folder name in
     signet's data folder that the name rule takes and isn't reserved.
   - **The pin goes** when no candidate holds a 1Password token.
   - **`opPinLeft`,** the 1Password row's `leftover`, takes the same
     candidates, so the two never disagree.
   - **Why the folders, not the store's listing:** on Linux the Secret
     Service lists by decrypting every item of the namespace (`secret-tool
     search --all`), and setup makes `<data>/<p>/` for every provider it sets
     up. ⚑ This session's pick.
   - **A folder removed by hand** can only drop the pin while a provider still
     holds a token. That provider's next call then refuses
     `pass-cli/missing`, and the owner runs setup again: it fails closed.
   - **A folder added by hand** can only keep a pin.
4. **status** prints `manager: <id>`, or `manager: none` with no token, then
   its lines as now. With `none`, it prints both managers' program lines
   (`pass-cli: ...`, then `op: ...`), each pin's path and version or
   `missing`, and `session: closed`; it reads no setting. With both tokens,
   `status` refuses `manager/other`.
   - **A store read that fails:** status prints `manager: unknown`, `token:
     unknown`, `store: <kind> (not answering)`, both program lines and
     `session: closed`, and exits 0, as it reports a failed store today.
   - **`status` with no `--provider`** prints one line per S4.3 candidate,
     `<p>: <manager id>|none|unknown|both`, and no other line, so the owner can
     see every provider set up, custom ones included. It prints no pin, path
     or value.
5. **help** gives one text for both managers:
   - both reference forms, `pass://<vault>/<item>/<field>` and
     `op://<vault>/<item>/[<section>/]<field>`, with each manager's part rule;
   - "a provider uses the manager it was set up with: `status --provider
     <p>` names it";
   - what leaves the machine with each manager, in 0034's words;
   - `<p>`'s line: "your harness's name (claude, codex or antigravity), or
     another only when the owner names it for the task".

   `HELP` and `OP_HELP` become one `HELP`, and each row's `help` member
   goes.

## S5 linear-app

1. **Its providers stay** claude, codex and antigravity (Q5).
2. **Its manager is the provider's,** as signet's `status --provider <p>`
   names it on its `manager:` line. linear-app's `managerOf` and its reading
   of `password-manager` go, and so does its `manager` refusal id.
   - **setup:** `signetReady` counts the provider ready when status exits 0,
     prints `token: present`, names a manager, and that manager's program
     line isn't `missing`. Both references must take that manager's scheme
     and part rule, else `ref`, whose words name that manager.
   - **guide:** uses the manager status names for its words and the
     references it prints; with `manager: none` it refuses
     `signet/not-ready`.
   - **mint:** passes the stored references to signet's `run`, which refuses
     `secret` when they aren't the provider's scheme. linear-app runs no
     status call of its own there.
   - **header, bridge, status and forget** read `linear-app.json` entries in
     either scheme, as forget does now, and run no status call: `header` runs
     on every Claude Code connection to Linear, and a Proton status would
     call `pass-cli`.
   - **forget's closing line and the rotate `NEXT` line** name "your password
     manager" when no status call ran.
3. **Readiness, words and refusals** are held by `linear-app.test.mjs` and
   `refusal-next.test.mjs`, with `manager` gone from its table.

## S6 The pact's text, install, threat model and docs

1. **The rule text (Q8).** signet's bullet loses `__PACT_MANAGER__`. Its
   second sentence reads: "When it needs one I have not saved yet, ask me to
   save it in the password manager `signet.mjs status --provider <p>` names,
   in the vault kept for agents only, and reach it by its reference the same
   way." It renders the same whatever the setting.
   - `MANAGER_TOKEN`, `managerLabel` and the render's fill go;
     `builder/build.mjs` stops filling the placeholder, and
     `builder/scriptorium.mjs` drops its label swap in `tool-signet`.
   - **`MANAGER_LABELS` stays:** the builder parses it from render-core's
     source for the setting's control.
   - **Its row in `docs/rule-reasons.md`** says the text names no manager
     because a provider's manager lives in the store.
   - **The default configuration is rebuilt** (`node
     builder/default-config.mjs`).
2. **The WARN lines (Q9).** One signet line and one linear-app line, the same
   whatever the setting; the 1Password table goes, and so does `toolsBlock`'s
   `manager` parameter and the value `gate/install-run.mjs` passes it.
   - **signet:** " and runs Proton Pass's CLI or 1Password's for each
     provider, as you set each one up, with that provider's token in the
     platform's secret store, or a file you chose on Linux; it fetches secrets
     into one command at a time. With Proton Pass, each use's reason and the
     items it used go there. With 1Password, the service-account token goes to
     each `op` call, where a command run through signet can read it, and the
     reason stays in signet's local log. Its deny rules on direct pass-cli and
     op use are a speed bump, not a gate."
   - **linear-app:** " and holds each provider's Linear token in the
     platform's secret store, or a file you chose on Linux, with references to
     the Linear client in the provider's password manager; it mints through
     signet, and sends the mint, the revoke of any token it replaces or
     refuses, and each Linear connector call to Linear. It needs signet."
   - **The setting** stays in `SETTINGS`, the builder, the preset and the
     Scriptorium page, described as "the manager signet's setup uses when you
     don't name one".
3. **The threat model.**
   - **signet's reach** (`Text steers a session`): "any secret every
     provider's agent grants reach" becomes "any secret the grants of every
     provider you set up reach, custom ones included, across the managers
     they use".
   - **Per provider, not per machine,** each line that ties a manager's flow,
     control or residual to "the manager chosen" or the setting:
     - *What leaves the machine*, the two `signet` lines: "for each provider
       set up with Proton Pass" and "for each provider set up with
       1Password";
     - signet's *Secrets by reference*: "in the scheme of the provider's
       manager, the one whose token it holds";
     - *1Password's token in the environment*: "for each provider set up
       with 1Password", the expiry condition holding for every such
       provider, custom ones included;
     - `Scope`'s 1Password entry: "when the owner sets up a provider with
       it".
   - **The setting:** `docs/signet.md`'s line that signet reads the setting
     on every run goes (S6.4). A provider's manager is what its stored token
     says; setup writes it through signet, and a process running as the owner
     can write the store past the guard's speed bump (`Agents share your OS
     user`).
   - **No new boundary, provider or class.** Both managers were already in
     `Scope`.
4. **Docs.**
   - **`docs/signet.md`:** "Choosing the manager" becomes "Providers and their
     managers": custom names and their rule; `setup --manager`; the setting
     as setup's default; that a provider keeps its manager until `forget`;
     that every provider set up joins what any session can reach, so a custom
     provider's agent or service account gets a test-only vault and an
     expiry, and is forgotten and revoked once its use is done; that `status`
     with no `--provider` lists the providers set up; the line that signet
     reads the setting on every run goes; the reference forms by manager. "Turning it off" and "A leaked token" name custom providers.
   - **`docs/linear-app.md`:** references in the provider's manager's scheme;
     its providers stay the three harnesses.
   - **`docs/install.md`'s tools block, `docs/reference.md`,
     `builder/scriptorium.mjs`'s rows:** the setting as setup's default.
   - **`CONTEXT.md`:** the term (S2.5).
   - **Housekeeping:** this spec's line in `docs/spec/README.md`; `node
     docs/toc.mjs` for docs whose headings change; a dated log, since the
     rules file's text and the gate change.

## S7 Tests

All against fakes, in `gate/tests/signet.test.mjs`,
`gate/tests/linear-app.test.mjs`, `gate/tests/refusal-next.test.mjs`,
`gate/tests/install-core.test.mjs` and the render and builder tests. No test
runs a real `op` or `pass-cli`.

1. **Names:** one passing custom name (`test-1p`) reaches setup, run, status
   and forget beside `claude` in one test store, and each one's targets and
   folder stay its own. One bad-case
   family for the rule and the reserved list: an upper-case name, a name with
   `.`, `pass-cli` and `nul` each refuse `provider`.
2. **The manager from the store:**
   - a provider holding a 1Password token runs `op` while the setting says
     `proton-pass`, and another holding a Proton token runs `pass-cli` in the
     same test store;
   - a setting no row has refuses neither `run` nor `status`;
   - a provider with both tokens refuses `manager/other` in `run`, `list` and
     `status`, and `forget` clears both;
   - a failed read of the other row refuses `store` in `run` while the
     provider's own token reads fine.
3. **setup:** `--manager 1password` with the setting on `proton-pass` sets up
   1Password; `--manager constructor` refuses `usage`; `--pass-cli`
   with `--manager 1password` refuses `usage`; with no `--manager`, a bad
   setting refuses `manager`.
4. **status:** `manager: none` for a provider with no token; `manager:
   unknown` with exit 0 on a failed store read; with no `--provider`, one
   line per provider set up, the custom one included.
5. **forget's pin cleanup:** forgetting a harness provider keeps the `op`
   pin while a custom provider holds a 1Password token (`opForget` and
   `opPinLeft` both), and it goes when the last one is forgotten.
6. **help:** one text, both reference forms.
7. **linear-app:** readiness by the `manager:` line, with a provider on each
   manager in one test; a reference in the other scheme refuses `ref`;
   `manager: none` refuses `signet/not-ready`; no mode reads the setting.
8. **Render and install:** signet's bullet renders the same with the setting
   on either value; the WARN lines are the same with either value.
9. **Refusal tables:** `provider`'s, `manager/other`'s and `manager`'s new
   words with their `NEXT` lines; linear-app's table without `manager`.
10. **The text checks at T2's Test,** recorded on its issue: a search of
    `docs/threat-model.md` finds no "chosen" or "setting picks" tied to
    signet, `docs/signet.md` no "reads it on every run", and `CONTEXT.md`
    holds S2.5's definition.

## S8 Acceptance claims

- **C1 Custom names.** signet takes every name S2.1's rule takes but S2.2's
  reserved ones, and keeps each one's targets and folder apart; any other
  name refuses `provider`. (S2, S7.1)
- **C2 A manager per provider.** `run`, `list` and `status` use the manager
  whose token the provider holds, read no setting, and refuse
  `manager/other` for a provider with both. Two providers on different
  managers run on one machine. (S3, S7.2, S7.4)
- **C3 setup chooses.** `setup --manager` picks the manager, the setting is
  its default, and the other manager's state still refuses `manager/other`.
  (S4.1, S7.3)
- **C4 forget.** It clears both managers' state for any provider, and the
  `op` pin stays while any provider, custom ones included, holds a 1Password
  token. (S4.3, S7.5)
- **C5 linear-app.** Its references, readiness and words follow the manager
  signet's status names for the provider; it reads no setting. (S5, S7.7)
- **C6 Text, install and docs.** The rule bullet and the WARN lines name no
  single manager and render the same whatever the setting; the threat
  model's lines, the docs and `CONTEXT.md` read as S6 says. (S6, S7.6,
  S7.8, S7.9, S7.10)
- **C8 Named interfaces.** These change: the `provider` rule and words,
  `--manager`, `status`'s `manager: none|unknown` and its no-provider form,
  one help text, the `manager/other` and `manager` NEXT lines,
  linear-app's `manager` id (gone), and the setting's meaning (setup's
  default). These stay: the store targets, the data folder's layout, the use
  log's fields, the `--provider` flag, every other refusal id, and the
  setting's key and values. (S2–S6, S7.9)
- **C7 Live, by the owner, after the stack merges and installs** (the issue's
  own step). On the owner's machine: `setup --provider <a custom name>
  --manager 1password`, then 0034's C11 1Password steps on it; and, with no
  change to Claude's setup, `status --provider claude` still names
  `proton-pass` and Claude's Linear login still mints. It ends with
  `forget --provider <the custom name>` and the owner revoking that service
  account in 1Password; `status --provider <the custom name>` then prints
  `manager: none`. The result, with no value, goes on PACT-232.

## S9 Tickets, route and rollback

1. **Route:** sensitive (auth), Thorough. The spec pair and the security pair
   read this spec; the security pair and the QA pair read each ticket's diff.
2. **Two tickets,** sub-issues of PACT-242, each its own session, T2 stacked
   on T1 (Q12):

   | Ticket | Builds | Closes |
   | --- | --- | --- |
   | T1 signet | the name rule and reserved names; the manager from the store; `setup --manager`; `status`'s `manager: none`; forget's pin cleanup; one help text; the refusal words; their tests | C1, C2, C3, C4 |
   | T2 linear-app and the text | linear-app's manager from status; the rule bullet; the WARN lines; the builder and Scriptorium words; the threat model; the docs; `CONTEXT.md`; generated files; the dated log | C5, C6 |

   - **A ticket's build is done** when its claims' tests pass under
     `athanor run changed` and `node typecheck/check.mjs` passes; its Test evidence is CI's `gate`, `gate-macos`
     and `gate-windows` passing on its reviewed head.
   - **C7 runs after merge and install,** as the issue says; it is not a gate
     run.
3. **Files:**
   - **Changed:** `pact/tools/signet.mjs`; `pact/tools/linear-app.mjs`;
     `gate/render-core.mjs` (signet's `TOOL_PARTS` row, the placeholder);
     `gate/install-core.mjs` (`TOOL_WARNS`, the 1Password table,
     `toolsBlock`); `gate/install-run.mjs` (its `toolsBlock` call);
     `builder/build.mjs`, `builder/scriptorium.mjs`,
     `builder/default-config/`; the tests S7 names; `docs/signet.md`,
     `docs/linear-app.md`, `docs/install.md`, `docs/reference.md`,
     `docs/threat-model.md`, `docs/rule-reasons.md`, `CONTEXT.md`,
     `docs/spec/README.md`.
   - **Not changed:** `keystore.mjs`, `gh-app.mjs`, `poster.mjs`, the guard's
     rows, the install pin's shape, any Grimoire file.
4. **Rollback.**
   - **Before reverting T1,** run `forget` for each custom provider (`status`
     with no `--provider` lists them) and revoke its agent or service account:
     an older signet refuses its name, so it can't forget it after. Then set
     `password-manager` to the manager the harness providers hold, since an
     older signet picks the manager by the setting again; a harness provider
     on the other manager gets `forget` and setup again.
   - **Reverting T2** puts the text back to naming the setting's manager.
     Nothing in the store moves.
   - **Anything `forget` missed** stays under `the-pact/signet/` in the store,
     as `docs/signet.md`'s "Turning it off" says.

## S10 What needs the owner

Each item is open until the owner confirms it. None holds up a build; all
are due before the stack leaves draft.

1. **The route and tier:** sensitive (auth), Thorough; the lead's pick.
2. **The reach residual (S2.4):** any session can name any provider set up,
   so a custom provider's grant joins what every session can reach, until
   the owner forgets it. No binding of session to provider. A session can
   pick a 1Password provider, whose token the command can read and whose
   use leaves no reason off the machine. The mitigation the owner would be
   accepting: each custom provider's grant is a test-only vault with an
   expiry, and it is forgotten and revoked when done (C7 ends that way).
3. **Q1 to Q12:** the lead's picks, Q8 and Q9 on this session's pushback.
4. **This session's own picks, flagged:** forget's pin cleanup by folder
   names, not the store's listing (S4.3); `status` printing both program
   lines for a provider with no manager, and listing providers with no
   `--provider` (S4.4); one help text (S4.5).

## S11 Left open

- **A binding of session to provider.** Trigger: a harness that tells signet
  which harness it is through something a session can't set.
- **Showing each provider's manager in the builder.** Trigger: the owner's
  ask; it would need the builder to read the store.
- **0034's left-open items** stand as written there.
