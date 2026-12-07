# Spec: linear-app, one Linear app per AI provider, through MCP

Status: draft 1, before the Design round. PACT-32. It sits beside
[0010](0010-agent-identity-guard.md) (the GitHub side of agent identity) and
uses the shared key store from [0026](0026-signet.md) S1. The spec counts once
it is on `main`.

- **Business driver:** the owner's ask, by voice on 2026-12-07, as the lead
  relayed it on the issue: "I'm just trying to standardize it into a pact
  tool, just like we have the GitHub identity." Each provider's sessions
  write to Linear as that provider's own Linear app. Where nothing else
  decides, take the option that is cheaper to reverse.
- **Route:** sensitive (auth). The tool mints, stores and serves bearer
  tokens: direct work on that surface. The lead picked Thorough, with the
  security pair on this spec and on each diff. The owner hasn't confirmed it.
- **Trade-off: the harness's OAuth window against the client-credentials
  mint.** The owner described the mechanism as "opening an OAuth window in the
  browser and clicking allow". The setup on disk doesn't work that way (S1). A
  harness's MCP OAuth registers a generic client and authorizes as the person
  who clicks Allow, so every session would write to Linear as the owner. That
  is what PACT-136 guards against, and it gives no per-provider identity. The
  client-credentials grant gives an app-actor token with no browser. It needs
  the app's client secret on the machine. The ask's goal, one identity per
  provider, decides it: the mint stays. Brought to the owner in S12.1.
- **Trade-off: a speed bump against a wall.** The machine and every process
  the owner starts are trusted (threat model, Scope). The header helper must
  hand the token to the harness, so any process running as the owner can get
  it, a steered session included. The deny rules (S7) stop a session's mistake
  and the plain routes, as signet's do.
- **Paired with signet.** The owner, by voice, relayed by the lead: "Well,
  maybe a better idea would be to pair it with signet." Today each mint reads
  the client id and secret from Proton Pass through a per-harness
  `pass-hello` script. Under this spec, signet's `run` reads them, as that
  provider's own Proton Pass agent identity, from the vault kept for agents
  (S4). The client secret never rests on the machine outside Proton Pass. Each
  read leaves Proton Pass's own record (`pass-cli agent monitor`), with the
  mint's reason. **Trade-off: signet becomes a dependency.** `linear-app`
  needs `signet` on the tools list and set up for each provider it serves.
  A mint fails while that provider's signet grant has expired. Proton Pass's
  audit trail and one secret path across the pact decide it.
- **How it mirrors `gh-app` and `signet`.** `gh-app` keeps one long-lived
  credential per provider (the GitHub App's key) and mints short tokens from
  it into the shared key store. `linear-app` does the same with Linear's
  client credentials, except that the long-lived credential stays in Proton
  Pass and is reached through signet. signet itself keeps only its own Proton
  Pass token in the key store. All three keep what they hold in the one store
  module (`keystore.mjs`), each under its own namespace, and run setup in the
  owner's own terminal.
- **Boundary:** the owner's own scripts in `~/.local/bin/` and their
  Credential Manager entries are not the pact's. The tool reads none of them
  and deletes none of them. Moving over is the owner's step (S9).

<!-- toc -->

- [S1 What works today](#s1-what-works-today)
- [S2 What others do](#s2-what-others-do)
- [S3 linear-app: the tool](#s3-linear-app-the-tool)
- [S4 The mint](#s4-the-mint)
- [S5 header and bridge: serving the token](#s5-header-and-bridge-serving-the-token)
- [S6 The server entries](#s6-the-server-entries)
- [S7 The install, the guard and the docs](#s7-the-install-the-guard-and-the-docs)
- [S8 Tests](#s8-tests)
- [S9 Moving over and rolling back](#s9-moving-over-and-rolling-back)
- [S10 Acceptance claims](#s10-acceptance-claims)
- [S11 Tickets](#s11-tickets)
- [S12 What needs the owner](#s12-what-needs-the-owner)
- [S13 Left open](#s13-left-open)

<!-- /toc -->

## S1 What works today

The owner's question, relayed by the lead: "if it's one MCP configuration or
installation, how is the Pact gonna be able to install it with a specific
application identity in each harness?"

The answer from the working setup on the owner's machine (read 2026-12-07,
no value copied): **one MCP endpoint, three server entries, three tokens.**
The app identity is not in the server. It lives in the token each entry reads.

| Harness | Server entry | How it connects | Token it reads |
| --- | --- | --- | --- |
| Claude Code | `linear-homunculus`, user scope in `~/.claude.json` | HTTP to `https://mcp.linear.app/mcp`, with a `headersHelper` that prints `{"Authorization":"Bearer …"}` | Credential Manager target `Linear/LINEAR_TOKEN` |
| Codex | `[mcp_servers.linear-wagner]` in `~/.codex/config.toml` | stdio: `node linear-mcp-bridge.mjs Linear/LINEAR_CODEX_TOKEN`, a bridge that relays JSON-RPC lines to the same URL | `Linear/LINEAR_CODEX_TOKEN` |
| Antigravity | `linear-euphorion` in `~/.gemini/antigravity/mcp_config.json` | the same bridge, stdio | `Linear/LINEAR_ANTIGRAVITY_TOKEN` |

1. **The bridge** reads the header through the same helper script, posts each
   line to the endpoint with `Mcp-Session-Id` and `MCP-Protocol-Version`
   carried over, parses JSON or SSE replies, reloads the header once on a 401,
   retries a read-only method once on a 5xx, refuses redirects and closes the
   session with a `DELETE` on exit.
2. **The mint** is one script per provider (`linear-mint`, `-codex`,
   `-gemini`). Each reads the app's client id and secret from a Proton Pass
   item (`linear_famulus`, `linear_codex`, `linear_euphorion`), posts
   `grant_type=client_credentials` with the fixed scopes
   `read,write,issues:create,comments:create` to
   `https://api.linear.app/oauth/token`, checks that the granted scopes match
   and that the lifetime is at least 29 days, revokes the token if either
   check fails, and writes it to Windows Credential Manager. It prints no
   secret. Sessions pick it up on Reconnect.
3. **Windows only.** Every piece uses PowerShell and Credential Manager.

The issue's "Done when" asks for create-only scopes. The working mint asks for
`read,write,issues:create,comments:create`, and the repo's tracker rules need
`write` to set an item's assignee and state. This spec keeps the working
scopes (S4.3). Brought to the owner in S12.3.

## S2 What others do

A short look, 2026-12-07, at Linear's developer docs and public write-ups.

- **Linear's client-credentials grant.** It must be switched on in the app's
  settings. It returns an app-actor token that reaches every public team,
  lasts 30 days and has no refresh token. A new one is requested on expiry.
  Linear keeps **one active client-credentials token per app**, so a new mint
  replaces the last. *Borrowed:* the whole mint (S4). *Consequence:* the
  token lives in one shared store entry per provider, never one per session
  (S3.2), and a reader that gets a 401 reloads it once (S5.2).
- **`actor=app` on the authorization-code flow.** Linear's other way to get an
  app actor. It opens a browser for a workspace admin and needs refresh-token
  handling. *Rejected:* it gives the same identity as client credentials with
  more moving parts, and a refresh token to keep.
- **The harness's own MCP OAuth** (dynamic or metadata-document client
  registration, a browser window and Allow). This is what Linear's MCP page
  describes and what gateways such as LiteLLM and Scalekit front. It
  authorizes as the person. *Rejected* for identity (see the first trade-off).
- **A bearer token in the `Authorization` header.** Linear's MCP server
  accepts an OAuth token or API key there in place of the interactive flow.
  Headless-agent guides (Scalekit's among them) mint an app-actor token by
  client credentials and send it this way. *Borrowed:* this is how S5 serves
  the token.
- **A personal API key.** It acts as the owner. *Rejected.*
- **Linear's `/mcp/readonly` endpoint.** It offers read tools only. *Not
  taken:* sessions must post comments and move states. A later choice per
  provider (S13.2).
- **Linear's Agents API (agent sessions, delegation).** It is for agents that
  Linear users assign work to inside Linear. *Out of scope:* the pact's
  sessions start outside Linear.

Sources: linear.app/developers/oauth-2-0-authentication,
linear.app/developers/oauth-actor-authorization, linear.app/docs/mcp,
docs.litellm.ai/docs/mcp_servers/linear, scalekit.com/blog/linear-mcp-server.

## S3 linear-app: the tool

1. **`pact/tools/linear-app.mjs`, an opt-in pact tool** named `linear-app` in
   the configuration's tools list, installed to `~/.pact/tools/` like
   `gh-app`. Node 24 or later, ESM, `node:` built-ins only, every side effect
   through an `io` object so tests inject fakes, as `keystore.mjs` does. It
   holds no Linear app name, id, workspace or team: the owner's names go in at
   setup.
2. **Where things live.**
   - **The client id and secret: in Proton Pass only,** in the item the owner
     names, in the vault the provider's signet agent is granted. The tool
     keeps the two references (`pass://<vault>/<item>/<field>`), never a
     value.
   - **The references, the server name and the harness:** in
     `~/.pact/linear-app.json`, one entry per provider, written by `setup`
     alone. It holds no value: a reference names where a secret is, and
     signet's own deny rules already treat references as fit for a session to
     see.
   - **The minted token: in the shared key store,** target
     `the-pact/linear-app/<provider>/token`, `{ "token", "expires_at",
     "scopes" }`, written by the mint alone. `NAMESPACES` in
     `pact/tools/keystore.mjs` becomes `['gh-app', 'signet', 'linear-app']`,
     and `PACT_MODULES.keystore` in `gate/install-core.mjs` lists it. *Why the
     key store and not Credential Manager directly:* on Windows the store's
     backend is Credential Manager, so the token sits where it sits today.
     The store also covers the macOS Keychain and a Linux Secret Service (or
     the owner-only folder), refuses targets outside the namespace, and comes
     with tests and deny rules that `gh-app` and `signet` already have. The
     token stays out of the environment, as the working mint already keeps
     it, so no program a harness starts inherits it.
3. **Modes.** `--provider` is required on every mode but `help`.
   - `setup --provider <p> --name <server name> --client-id <pass ref>
     --client-secret <pass ref>` (S3.4, S6).
   - `mint --provider <p>` (S4).
   - `header --provider <p>`: Claude Code's header helper (S5.1).
   - `bridge --provider <p>`: the stdio bridge for Codex and Antigravity
     (S5.2).
   - `status [--provider <p>]`: for each provider, whether a client is stored,
     the token's expiry date and scopes, and whether each harness's entry is
     present and the pact's own (S6.3). It prints no value.
   - `forget --provider <p>`: revokes the token at Linear (best effort, its
     result printed as `revoked`, `failed` or `none`), deletes the token
     target and the provider's entry in `linear-app.json`, and removes the
     provider's server entry (S6.4). The client stays in Proton Pass.
   - `help`.
4. **`setup` takes references, never values.** `--client-id` and
   `--client-secret` must each be a reference of signet's form (0026 S5.2);
   anything else refuses before any spawn, so no value can go in by mistake.
   Setup refuses unless `signet` is on the tools list and `signet.mjs status
   --provider <p>` reports that provider ready. It writes the provider's
   entry in `linear-app.json`, runs the mint once (S4), and writes the
   harness entry (S6) only if that mint passes. It refuses in a cloud session
   (`CLAUDE_CODE_REMOTE` set), as `gh-app` and `signet` do. The owner runs it
   in their own terminal.
5. **Every refusal names its way out** (`REFUSED`, then `NEXT:`), and each is
   added to `gate/tests/refusal-next.test.mjs`'s table.
6. **Output carries no value.** The tool's `io.secrets` set (keystore's
   `guard`) holds the client id and secret while the mint has them, and
   every token it reads or mints. A
   write to standard output or standard error that contains one is refused
   and replaced by a fixed refusal. `header` is the one exception: its single
   line of output is the header (S5.1).

## S4 The mint

1. **Through signet.** A mint runs
   `<node> <signet.mjs> run --provider <p> --reason "linear-app: mint the <p> Linear token" --secret LINEAR_APP_CLIENT_ID=<ref> --secret LINEAR_APP_CLIENT_SECRET=<ref> -- <node> <linear-app.mjs> --child-mint --provider <p>`,
   with the references from `linear-app.json`. signet has `pass-cli` resolve
   them as the provider's agent identity, with the reason sent to Proton
   Pass, and starts the child with the two values in its environment only.
   The child (`--child-mint`, not in the help) reads the two variables,
   makes the request below, stores the token, and prints one fixed status
   line and nothing else. It refuses unless both variables are set. It runs
   only under signet: nothing else holds the values, and a session's direct
   run of `--child-mint` is denied (S7.2). On a signet refusal
   (exit `125`), the mint prints signet's refusal id and says to run
   `signet.mjs status --provider <p>` in the owner's terminal.
2. **One request:** `POST https://api.linear.app/oauth/token`,
   `application/x-www-form-urlencoded`, `grant_type=client_credentials`,
   `scope`, `client_id`, `client_secret`, with no redirect followed and a
   30-second timeout.
3. **Scopes are fixed in the tool:** `read,write,issues:create,comments:create`,
   never `admin`. No argument changes them.
4. **Checks before storing,** as the working script makes them: the granted
   scopes, split on commas and spaces, sorted and de-duplicated, equal the
   asked set; `expires_in` is a number of at least 29 days. On a failed check
   it revokes the token (`POST https://api.linear.app/oauth/revoke`) and
   stores nothing. On a failed revoke it says to rotate the client secret in
   Linear.
5. **A refused mint prints** the HTTP status and Linear's `error` code only
   when it matches `^[a-z_]{1,40}$`, else `unexpected`. It prints no response
   body.
6. **When it mints.** `setup` mints once. `mint` mints on the owner's command.
   `header` and `bridge` mint when the stored token is missing or expires
   within 3 days, so no session waits on the owner every 30 days. Each of
   those mints goes through signet as S4.1 says, so it fails while the
   provider's signet grant has expired. `header` and `bridge` then go on
   with the old token while it is still valid, and fail with signet's way
   out once it isn't. Two
   processes minting at once each replace the other's token (S2). So a mint
   holds a lock file in the tool's data folder (`O_EXCL`, stale after 60
   seconds), and a process that finds the lock waits up to 10 seconds, then
   reads the store again.

## S5 header and bridge: serving the token

1. **`header`** prints exactly `{"Authorization":"Bearer <token>"}` and a
   newline, and nothing else on success. It mints first when S4.6 says so. On
   any failure it prints nothing to standard output, one line to standard
   error, and exits non-zero. Claude Code then shows the connector as failed.
2. **`bridge`** relays JSON-RPC lines between standard input/output and
   `https://mcp.linear.app/mcp`, ported from the owner's bridge (S1.1) with
   its behaviour kept: session id and protocol version carried over, JSON and
   SSE replies, redirects refused, a 60-second timeout per request, the
   header reloaded once on a 401 (from the store, minting if S4.6 says so),
   one retry of a read-only method on 500, 502 or 503, and a `DELETE` of the
   session on exit. It reads the token from the store in-process, with no
   child process. It prints no header and no token to either stream.
3. **The endpoint is fixed in the tool.** No argument, environment variable or
   configuration changes it, so a token goes only to Linear.

## S6 The server entries

The owner asked for one tool, like the GitHub identity, that sets all three
harnesses up. Per S1, each harness gets its own entry, and the entry's
provider picks the app.

1. **What `setup` writes**, with `<node>` the absolute path of the Node that
   runs setup and `<tool>` the installed tool's absolute path:
   - Claude Code: a user-scope entry,
     `{"type":"http","url":"https://mcp.linear.app/mcp","headersHelper":"\"<node>\" \"<tool>\" header --provider claude"}`.
     It is written with `claude mcp add-json --scope user <name> '<json>'`, so
     the tool never edits `~/.claude.json` itself.
   - Codex: `[mcp_servers.<name>]` with `command = "<node>"` and `args =
     ["<tool>", "bridge", "--provider", "codex"]`, written with `codex mcp add
     <name> -- <node> <tool> bridge --provider codex`.
   - Antigravity: `mcpServers.<name> = {"command":"<node>","args":["<tool>",
     "bridge","--provider","antigravity"]}` in
     `~/.gemini/antigravity/mcp_config.json`. Antigravity has no command for
     this, so the tool edits the file. It reads and parses the file, refuses
     if it doesn't parse, changes only that one key, writes a temporary file
     beside it and renames it over the old one, and keeps a copy as
     `mcp_config.json.bak-linear-app`.
2. **`<name>` is the owner's** (`--name`), matching
   `^[a-z][a-z0-9-]{0,63}$`. The examples use the owner's names
   (`linear-homunculus`, `linear-wagner`, `linear-euphorion`). Nothing in the
   pact names them.
3. **Never over someone else's entry.** Before writing, setup reads the
   harness's entry of that name (`claude mcp get`, `codex mcp get`, the JSON
   key). An entry is the pact's when its command line names this tool's
   installed path and `--provider <p>`. Setup replaces an entry that is the
   pact's, writes when there is none, and refuses when the entry is someone
   else's unless `--replace` is given. With `--replace` it prints the old
   entry's shape, with the value of every key whose name holds `token`,
   `secret`, `key`, `auth`, `bearer`, `password` or `cookie` (any case)
   shown as `<redacted>`.
4. **`forget` removes only the pact's entry** (S6.3) and leaves any other
   entry of that name in place, saying so.
5. **The install doesn't write these entries.** Seam A refuses `mcpServers` in
   the install's overlay, and that ban stays (`BANNED_SETTINGS`). The owner
   runs setup, as with `gh-app` and `signet`. The install's dry run prints the
   tool's `status` lines when `linear-app` is on the tools list.

## S7 The install, the guard and the docs

1. **The install** adds `linear-app` to `PACT_TOOLS` and its line to the
   tools description, in the same style as signet's line: what it holds (each
   provider's Linear token in the platform's secret store, and references to
   the Linear client in Proton Pass), what it sends (the mint, through signet,
   and the MCP traffic, to Linear only), that it needs signet, and that its
   deny rules are a speed bump. The dry run warns when `linear-app` is on the
   tools list and `signet` isn't.
2. **Deny rules and the guard,** in the same places signet's are (Claude
   Code's deny rules and its guard hook, and the shared guard for Codex and
   Antigravity): a session may run `linear-app.mjs status` and `help`. It may
   not run `setup`, `mint`, `header`, `bridge`, `forget` or `--child-mint`
   (in any segment, a `signet.mjs run`'s command included), or read the
   `the-pact/linear-app/` store targets. Each deny reason names its way out:
   "Linear goes through your harness's Linear connector. Ask the owner to run
   linear-app setup." The harness starts `header` and `bridge` itself, outside
   the guard.
3. **The threat model** gains one entry under `Text steers a session`: a
   steered session can get a provider's Linear token by running the helper
   another way, and use it off the machine until it expires or the next mint
   replaces it. A steered session can also put the client references into a
   `signet.mjs run` of its own and get the client secret, as signet's entry
   already says of any secret its grants reach. That secret mints app tokens
   until the owner rotates it in Linear. The deny rules, the 30-day lifetime
   and the owner's grants in Proton Pass are the bound.
4. **Docs:** a new `docs/linear-app.md` (setting it up, where the client and
   token are kept, what it doesn't stop, moving over, turning it off, a leaked
   secret), added to AGENTS.md's agent-facing list. `docs/reference.md` lists
   the tool. `docs/agents/issue-tracker.md`'s Linear section says each
   provider posts through its own Linear connector and names no token
   variable. `docs/rule-reasons.md` gains a line only if the rules file
   changes. This spec doesn't change it.

## S8 Tests

All through fakes (`io`), with no network and no real store:

1. Mint: the signet command line is exactly S4.1's, with the references from
   `linear-app.json` and no value; a signet refusal (`125`) prints its id and
   the way out; the child refuses without both variables. Scope mismatch and short lifetime each revoke and store nothing; a
   good grant stores `{ token, expires_at, scopes }`; a refused grant prints
   the status and a sanitized code only.
2. The no-value rule: a fake token and secret appear in no output of any mode
   but `header`'s one line.
3. `header` and `bridge` mint when the token expires within 3 days, and not
   otherwise. The lock lets one of two minters through.
4. Bridge: a 401 reloads once and then fails; a redirect is refused; SSE and
   JSON replies are both relayed; the endpoint can't be changed.
5. Entries: each harness's entry is written as S6.1 says; an entry that isn't
   the pact's is refused without `--replace`; the Antigravity edit keeps every
   other key, refuses a file that doesn't parse, and leaves a backup.
6. `setup` refuses anything but a reference in `--client-id` and
   `--client-secret`, refuses when signet isn't on or that provider isn't
   ready, and refuses in a cloud session.
7. The guard and deny rules: one bad case each (a session running `mint`, one
   running `--child-mint` under `signet.mjs run`, and one reading the store
   target), per AGENTS.md's one-per-family rule.

## S9 Moving over and rolling back

1. **Moving over** (in `docs/linear-app.md`): set signet up for each
   provider if it isn't; give each provider's signet agent the Linear client
   item it needs (today's items sit in a vault the owner's own scripts read,
   so move them to the vault kept for agents, or grant it); turn the tool on
   and install; run `setup` for each provider with the items' references and
   the same server name, and `--replace`
   over the owner's existing entry; check `status`; Reconnect each harness's
   connector. Then the owner may delete the old Credential Manager entries
   (`Linear/LINEAR_*TOKEN`) and the old scripts. Setup's own mint replaces the
   old token at Linear (one per app, S2), so the old entries stop working
   when setup runs.
2. **Rolling back:** `forget` for each provider, take `linear-app` off the
   tools list, install; restore the owner's own entries from their scripts or
   from `mcp_config.json.bak-linear-app`, and run the old mint scripts.

## S10 Acceptance claims

- **C1** On Windows, macOS and Linux, `setup --provider <p>` with two Proton
  Pass references reads the client through signet as that provider's agent,
  mints a token with exactly the four scopes and at least 29 days left, and
  writes that harness's entry; `status` then shows all three, with no value.
- **C2** In each of the three harnesses, a session's Linear comment made
  through the entry setup wrote shows that provider's app as its author.
  Checked by hand by the owner, once per harness.
- **C3** No mode prints the client id, the client secret or a token, except
  `header`'s one line; no record, log or refusal holds any of them; no file
  the tool writes holds the client id or secret.
- **C4** A token within 3 days of expiry is replaced on the next connect
  without the owner's action, and two connects at once leave one valid
  token in the store.
- **C5** Setup never overwrites an entry that isn't the pact's without
  `--replace`, and `forget` never removes one.
- **C6** A session's attempt to run `mint`, `setup`, `header`, `bridge`,
  `forget` or `--child-mint`, or to read the store targets, is denied with a `NEXT:`-style way
  out, in all three harnesses.
- **C7** The install never writes an MCP entry; seam A's ban is unchanged.

## S11 Tickets

Thorough: one session per ticket, each a sub-issue of PACT-32 with its own PR.

- **T1** The key store namespace and `linear-app.mjs`'s `setup` (references
  and the first mint only), `mint` through signet, `header`, `status`, `forget` (store only) and `help`, with S8.1–3,
  S8.6. C1 (store part), C3, C4.
- **T2** `bridge` (S5.2) and the three harness entries (S6), with S8.4–5. C1,
  C2, C5.
- **T3** The install, deny rules, guard, threat model entry and docs (S7),
  with S8.7. C6, C7. It waits on PACT-152's PR (#808) wherever that PR
  rewrites the same install code.

## S12 What needs the owner

1. **The mechanism.** The client-credentials mint that works today, not the
   harness's browser OAuth, which would act as you (first trade-off). The
   lead picked the mint.
2. **signet as the backbone,** as the owner suggested: the client stays in
   Proton Pass and each mint reads it through signet. That makes `linear-app`
   need signet, and the Linear client items move to the vault kept for agents
   (S9.1).
3. **The scopes.** The working four (`read,write,issues:create,comments:create`)
   or the issue's create-only three. Create-only can't set the assignee or the
   state.
4. **The route.** The sensitive route (Thorough, security pair), as the lead
   picked.

## S13 Left open

1. Whether `header` and `bridge` should mint by themselves (S4.6) or only
   warn and leave the mint to the owner. The spec mints, to keep sessions
   working through the 30-day expiry.
2. A read-only provider, on `/mcp/readonly`, for a harness that should only
   read Linear.
3. Codex can send a bearer token from an environment variable
   (`bearer_token_env_var`) with no bridge. The working setup avoids it,
   since every program the harness starts would inherit the token. The spec
   keeps the bridge.
