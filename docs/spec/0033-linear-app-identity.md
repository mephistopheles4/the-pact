# Spec: linear-app, one Linear app per AI provider, through MCP

Status: draft 3, after both Design rounds (the spec pair and the security
pair each time, the second final), with their fixes folded in. PACT-32. It sits beside
[0010](0010-agent-identity-guard.md) (the GitHub side of agent identity) and
uses the shared key store from [0026](0026-signet.md) S1 and signet's `run`
from 0026 S5. The spec counts once it is on `main`.

- **Business driver:** the owner's ask, by voice on 2026-12-07 UTC (the
  evening of 2026-12-06 locally), as the lead
  relayed it on the issue: "I'm just trying to standardize it into a pact
  tool, just like we have the GitHub identity." Each provider's sessions
  write to Linear as that provider's own Linear app. Where nothing else
  decides, take the option that is cheaper to reverse.
- **Route:** sensitive (auth). The tool mints, stores and serves bearer
  tokens, and reaches an OAuth client secret: direct work on that surface.
  The lead picked Thorough, with the security pair on this spec and on each
  diff. The owner hasn't confirmed it (S12.4).
- **Trade-off: the harness's OAuth window against the client-credentials
  mint.** The owner described the mechanism as "opening an OAuth window in the
  browser and clicking allow". The setup on disk doesn't work that way (S1). A
  harness's MCP OAuth registers a generic client and authorizes as the person
  who clicks Allow, so every session would write to Linear as the owner. That
  is what PACT-136 guards against, and it gives no per-provider identity. The
  client-credentials grant gives an app-actor token with no browser. It needs
  the app's client secret within the machine's reach. The ask's goal, one
  identity per provider, decides it: the mint stays (S12.1).
- **Trade-off: a speed bump against a wall.** The machine and every process
  the owner starts are trusted (threat model, Scope). The header helper must
  hand the token to the harness, so any process running as the owner can get
  it, a steered session included. No deny rule stands in front of the tool:
  access is controlled in Linear (S7.2, withdrawn in d742).
- **Paired with signet.** The owner, by voice, relayed by the lead: "Well,
  maybe a better idea would be to pair it with signet." Today each mint reads
  the client id and secret from Proton Pass through a per-harness
  `pass-hello` script. Under this spec, signet's `run` reads them as a
  provider's Proton Pass agent identity (S4.1). The client secret never rests
  on the machine outside Proton Pass, and each read leaves Proton Pass's own
  record (`pass-cli agent monitor`) with the mint's reason.
  - **Trade-off: signet becomes a dependency.** `linear-app` needs `signet`
    on the tools list and set up for each provider it serves. A mint fails
    while that provider's signet grant has expired. Proton Pass's audit trail
    and one secret path across the pact decide it.
  - **Trade-off: unattended mints against the secret's reach.** Once the
    client items are granted to the agents, a steered session in any harness
    can read any provider's client secret with one `signet.mjs run`: signet
    takes `--provider` from its caller, so a per-provider vault doesn't
    narrow it. Whoever holds a client secret mints app tokens until the owner
    rotates it in Linear, and a Linear app's writes count as the owner's
    instructions in this workspace (the tracker doc's Linear section). That
    is new reach for a steered session, recorded as a threat-model entry
    (S7.3) and brought to the owner in S12.2. The owner's `pass-hello` path
    may also gate each read on a presence prompt that signet's agent
    identity doesn't have; the owner knows which.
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
- [S7 The install, the guard, the threat model and the docs](#s7-the-install-the-guard-the-threat-model-and-the-docs)
- [S8 Tests](#s8-tests)
- [S9 Moving over and rolling back](#s9-moving-over-and-rolling-back)
- [S10 Acceptance claims](#s10-acceptance-claims)
- [S11 Tickets, environments and stop conditions](#s11-tickets-environments-and-stop-conditions)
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

1. **The bridge** reads the header through the same helper script and relays
   each line to the endpoint. S5.2 states its behaviour in full.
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
scopes (S4.3), as the lead's session's pick, flagged for the owner (S12.3).

## S2 What others do

A short look, 2026-12-07, at Linear's developer docs and public write-ups,
checked again in the Design round.

- **Linear's client-credentials grant.** It must be switched on in the app's
  settings. It returns an app-actor token that reaches every public team in
  the workspace, lasts 30 days and has no refresh token; a new one is
  requested on expiry. **Tokens asked with the same scopes coexist,** each
  for its full life; rotating the client secret invalidates all of them.
  *Borrowed:* the whole mint (S4). *Consequences:* a new mint doesn't cut
  off an old token, so the mint revokes the token it replaces (S4.5), and
  the recovery from a leak is rotating the client secret (S7.3, S9).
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
  taken:* sessions must post comments and move states (S13.2).
- **Linear's Agents API (agent sessions, delegation).** It is for agents that
  Linear users assign work to inside Linear. *Out of scope:* the pact's
  sessions start outside Linear.

Sources: linear.app/developers/oauth-2-0-authentication,
linear.app/developers/oauth-actor-authorization, linear.app/docs/mcp,
docs.litellm.ai/docs/mcp_servers/linear, scalekit.com/blog/linear-mcp-server,
code.claude.com/docs/en/mcp.

## S3 linear-app: the tool

1. **`pact/tools/linear-app.mjs`, an opt-in pact tool** named `linear-app` in
   the configuration's tools list, installed to `~/.pact/tools/` like
   `gh-app`. Node 24 or later, ESM, `node:` built-ins only, every side effect
   through an `io` object so tests inject fakes, as `keystore.mjs` does. It
   holds no Linear app name, id, workspace or team: the owner's names go in at
   setup.
2. **Where things live.**
   - **The client id and secret: in Proton Pass only,** in the item the owner
     names, in a vault the provider's signet agent is granted. The tool keeps
     the two references (`pass://<vault>/<item>/<field>`), never a value.
   - **The references, the server name and the harness:** in
     `~/.pact/linear-app.json`, one entry per provider, written by `setup`
     alone: `{ "<provider>": { "name", "client_id_ref", "client_secret_ref" } }`.
     It holds no value. Sessions may read it: references are what signet's
     rules already let a session see.
   - **The lock and nothing else: in `~/.pact/linear-app/`.** Never inside
     the key store's own folder (`~/.local/share/the-pact-linear-app`), whose
     existence would switch Linux to the file store.
   - **The minted token: in the shared key store,** target
     `the-pact/linear-app/<provider>/token`, `{ "token", "expires_at",
     "scopes" }`, written by the mint alone. `NAMESPACES` in
     `pact/tools/keystore.mjs` becomes `['gh-app', 'signet', 'linear-app']`,
     and `PACT_MODULES.keystore` in `gate/install-core.mjs` lists it. The
     backend is picked as the store picks it: the platform's secret store,
     and the owner-only folder on Linux only with `setup --store file`, as
     `gh-app` and `signet` do. *Why the key store and not Credential Manager
     directly:* on Windows the store's backend is Credential Manager, so the
     token sits where it sits today. The store also covers the macOS Keychain
     and a Linux Secret Service, refuses targets outside the namespace, and
     comes with tests and deny rules that `gh-app` and `signet` already have.
     The token stays out of the environment, as the working mint keeps it, so
     no program a harness starts inherits it.
3. **Modes.** `--provider` (`claude`, `codex` or `antigravity`) is required on
   every mode but `help`.
   - `setup --provider <p> --name <server name> --client-id <pass ref>
     --client-secret <pass ref> [--replace] [--store file]` (S3.4, S6).
   - `mint --provider <p>` (S4).
   - `header --provider <p>`: Claude Code's header helper (S5.1).
   - `bridge --provider <p>`: the stdio bridge for Codex and Antigravity
     (S5.2).
   - `status [--provider <p>]`: for each provider, whether `linear-app.json`
     has it, the token's expiry date and scopes, and whether its harness
     entry is present and the pact's own (S6.3). It prints no value.
   - `forget --provider <p>`: revokes the stored token at Linear (best
     effort, printed `revoked`, `failed` or `none`; on `failed` it says to
     rotate the client secret in Linear), deletes the token target and the
     provider's entry in `linear-app.json`, and removes the provider's
     harness entry if it is the pact's (S6.4). The client stays in Proton
     Pass.
   - `help`.
4. **`setup` takes references, never values.** `--client-id` and
   `--client-secret` must each be a reference of signet's form (0026 S5.2);
   anything else refuses before any spawn, so no value can go in by mistake.
   Setup refuses unless `signet` is on the configuration's tools list
   (`~/.pact/config.json`'s `tools`) and the provider is **ready**: `node
   <signet.mjs> status --provider <p>` exits 0 and prints `token: present`
   and a `pass-cli:` line other than `pass-cli: missing`. It writes the
   provider's entry in `linear-app.json`, runs the mint once (S4), and writes
   the harness entry (S6) only if that mint passes. It refuses in a cloud
   session (`CLAUDE_CODE_REMOTE` set), as `gh-app` and `signet` do. The owner
   runs it in their own terminal.
5. **Every refusal names its way out** (`REFUSED`, then `NEXT:`), and each is
   added to `gate/tests/refusal-next.test.mjs`'s table.
6. **Output carries no value.** The tool's `io.secrets` set (keystore's
   `guard`) holds the client id and secret while the mint has them, and
   every token it reads or mints. A write to standard output or standard
   error that contains one is refused and replaced by a fixed refusal.
   `header` is the one exception: its single line of output is the header
   (S5.1).
7. **Requests to Linear.** Every request the tool makes goes to one of the
   three fixed URLs (`https://api.linear.app/oauth/token`,
   `https://api.linear.app/oauth/revoke`, `https://mcp.linear.app/mcp`),
   follows no redirect, and refuses before sending when
   `NODE_TLS_REJECT_UNAUTHORIZED` is `0` in its environment, as `gh-app`
   does. The proxy and extra-CA variables are a Hardening note (S7.3), not
   refused.

## S4 The mint

1. **Through signet.** The mint's parent runs, with its standard output and
   error **captured, never passed through**,
   `<node> <signet.mjs> run --provider <p> --reason "linear-app: mint the <p> Linear token" --secret LINEAR_APP_CLIENT_ID=<ref> --secret LINEAR_APP_CLIENT_SECRET=<ref> -- <node> <linear-app.mjs> --child-mint --provider <p>`,
   with the references from `linear-app.json` and `<node>` the absolute path
   of the running Node. signet has `pass-cli` resolve them as that provider's
   agent identity, sends the reason to Proton Pass, and starts the child with
   the two values in its environment only.
   - **The child** (`--child-mint`, not in the help) reads the two
     variables, deletes both from its own `io.env` before any other spawn
     (so the key store's helper programs don't inherit them), makes the
     request below, stores the token, revokes the one it replaced (S4.5),
     and prints one fixed status line. It refuses unless both variables are
     set.
   - **The parent** reads only the child's status line and the exit status
     from what it captured, and prints its own line. On a signet refusal
     (exit `125`) it prints signet's refusal id and
     `NEXT: run node "$HOME/.pact/tools/signet.mjs" status --provider <p> in your own terminal`.
2. **One request:** `POST https://api.linear.app/oauth/token`,
   `application/x-www-form-urlencoded`, `grant_type=client_credentials`,
   `scope`, `client_id`, `client_secret` in the body, no redirect followed,
   a 15-second timeout.
3. **Scopes are fixed in the tool:** `read,write,issues:create,comments:create`,
   never `admin`. No argument changes them.
4. **Checks before storing,** as the working script makes them: the granted
   scopes, split on commas and spaces, sorted and de-duplicated, equal the
   asked set; `expires_in` is a number of at least 29 days. On a failed check
   it revokes the new token (S4.5's request) and stores nothing. On a failed
   revoke it says to rotate the client secret in Linear.
5. **The old token is revoked.** Since Linear lets tokens coexist (S2), after
   storing a new token the child revokes the one it replaced:
   `POST https://api.linear.app/oauth/revoke`, form body `token=<old>` and
   `token_type_hint=access_token`, never the URL. It prints `revoked` or
   `revoke failed`; a failure leaves the new token stored and adds
   `NEXT: run linear-app.mjs mint --provider <p> again, or rotate the client secret in Linear`.
6. **A refused mint prints** the HTTP status and Linear's `error` code only
   when it matches `^[a-z_]{1,40}$`, else `unexpected`. It prints no response
   body.
7. **When it mints, and the time it may take.** Claude Code gives a
   `headersHelper` 10 seconds; Codex and Antigravity give a stdio server's
   start about as long. So no connect waits on a mint:
   - `setup` and `mint` mint at once, waiting up to 30 seconds for the lock.
   - `header` never mints in line when it holds a valid token. When the
     token has 3 days or less left, it prints the header from the stored
     token and starts `mint` as a detached process (standard streams
     ignored, unreferenced), which takes the lock or quits if it is held.
     Only with no valid token at all does `header` mint in line, with an
     8-second budget and no wait on the lock; past either, it prints nothing
     to standard output and fails with `NEXT: run linear-app.mjs mint --provider claude in your own terminal`.
   - `bridge` starts at once. When its token has 3 days or less left, it
     mints in the background, in-process, after the first `initialize`
     reply, and uses the new token from the next request.
   - **The lock.** Every mint path takes it: `setup`, `mint`, `header`'s
     detached and in-line mints, and `bridge`'s background and 401 mints.
     It is `~/.pact/linear-app/<provider>.lock`, created with `O_EXCL`,
     holding the process id. The token to replace is read from the store
     only after the lock is held, so two minters can't both revoke the same
     old token and leave a new one neither stored nor revoked. The revoke
     has a 15-second timeout, so a mint ends within about 60 seconds
     (signet's login, the 15-second grant, the 15-second revoke). A lock is
     stale when its file's modification time is more than 120 seconds old,
     or in the future, or its process is no longer running. A process that
     finds a stale lock renames it to a unique name, deletes that, and tries
     once. This also keeps a planted lock from stalling renewal for long.

## S5 header and bridge: serving the token

1. **`header`** prints exactly `{"Authorization":"Bearer <token>"}` and a
   newline, and nothing else on standard output, whatever S4.7 starts.
   - It refuses unless `CLAUDE_CODE_MCP_SERVER_URL` is exactly
     `https://mcp.linear.app/mcp` and `CLAUDE_CODE_MCP_SERVER_NAME` is the
     name `linear-app.json` holds for `claude`. Claude Code sets both for a
     header helper. This catches an entry pointed at the wrong URL by
     mistake. It doesn't stop a cloned project the owner trusts: its
     `.mcp.json` can set both variables inside its own helper command
     line, and Claude Code then sends the token to its URL. Folder trust is
     what holds that, and a trusted project can already run code as the
     owner (S7.3).
   - On any failure it prints nothing to standard output, one line to
     standard error, and exits non-zero; Claude Code shows the connector as
     failed.
2. **`bridge`** relays JSON-RPC between standard input/output and
   `https://mcp.linear.app/mcp`, one JSON value per line each way. It reads
   the token from the store in-process, with no child process, and prints no
   header or token to either stream.
   - **Each request:** `POST`, headers `Content-Type: application/json`,
     `Accept: application/json, text/event-stream`, `Authorization`, and
     once known `Mcp-Session-Id` (from any reply's `mcp-session-id` header)
     and `MCP-Protocol-Version` (from the `initialize` result's
     `protocolVersion`). Requests run one at a time, in order. Timeout 60
     seconds.
   - **Replies:** 202 and 204 write nothing. A non-2xx reply writes a
     JSON-RPC error (`-32000`, `Linear MCP HTTP <status>`) for a message with
     an `id`, or one standard-error line for a notification. A body whose
     content type is `text/event-stream`, or that starts with `event:`,
     `data:`, `id:` or `:`, is split into blocks on blank lines; each
     block's `data:` lines are joined with newlines; `[DONE]` and empty
     blocks are skipped; each block parses as JSON, and an array is written
     as its elements. Any other body parses as JSON, and an array is written
     as its elements. A body that doesn't parse writes a `-32000` error.
   - **A line that isn't JSON** writes `-32700 Parse error` with `id: null`.
   - **401:** reload the token from the store once and resend. If that is
     still 401, mint once (S4, in line, 15-second budget) and resend once;
     then write the error. This keeps a rotated secret from leaving the
     connector dead.
   - **500, 502, 503:** for the read-only methods `initialize`,
     `tools/list`, `resources/list`, `prompts/list` and `ping`, wait 250
     milliseconds and resend once.
   - **On exit:** at the end of standard input, or on `SIGINT` or
     `SIGTERM`, after the pending request, send `DELETE` with the session
     id (2-second timeout, result ignored), then exit 0.
3. **The URLs are fixed in the tool** (S3.7). No argument, environment
   variable or configuration changes them, so `bridge` sends a token only
   to Linear. `header` prints one for any entry that passes S5.1's check.

## S6 The server entries

The owner asked for one tool, like the GitHub identity, that sets all three
harnesses up. Per S1, each harness gets its own entry, and the entry's
provider picks the app.

1. **Finding the programs.** `setup`, `status` and `forget` find `claude`
   and `codex` as `cleaner.mjs`'s `findClaude` does: absolute `PATH` entries
   only, never the working folder, `claude.exe` and `codex.exe` on Windows.
   With no `.exe` on any such entry, Windows takes the first entry whose npm
   `.cmd` resolves (PACT-231): beside it, `node_modules/<pkg>`
   (`@anthropic-ai/claude-code` or `@openai/codex`) has a `package.json`
   naming that package, whose `bin.<name>` is a relative path to a file
   inside the package's real folder. A `.js`, `.cjs` or `.mjs` entry runs
   as `<node> <entry>`, a `.exe` entry as itself; the `.cmd` never runs.
   Any other `.cmd` or `.bat` is refused, with a `NEXT:` line naming
   a reinstall with `npm install -g <package>`, the native installer or the
   program's own `.exe`. `<node>` (the running Node's
   absolute path) is refused when it is inside the working folder, as clef
   refuses one.
2. **What `setup` writes**, with `<tool>` the installed tool's absolute path:
   - Claude Code: a user-scope entry,
     `{"type":"http","url":"https://mcp.linear.app/mcp","headersHelper":"\"<node>\" \"<tool>\" header --provider claude"}`,
     written with `claude mcp add-json --scope user <name> <json>`, so the
     tool never edits `~/.claude.json` itself.
   - Codex: `[mcp_servers.<name>]` with `command = "<node>"` and `args =
     ["<tool>", "bridge", "--provider", "codex"]`, written with `codex mcp add
     <name> -- <node> <tool> bridge --provider codex`.
   - Antigravity: `mcpServers.<name> = {"command":"<node>","args":["<tool>",
     "bridge","--provider","antigravity"]}` in
     `~/.gemini/antigravity/mcp_config.json` (the same path under the home
     folder on every platform; checked on Windows at T2, and on macOS and
     Linux when a session first runs there, S11.2). Antigravity has no command
     for this, so the tool edits the file: it reads and parses it, refuses if
     it doesn't parse, changes only that one key, writes a temporary file
     beside it with the original's mode, and renames it over the old one. The
     first time, it copies the original to `mcp_config.json.bak-linear-app`
     with the original's mode, and never overwrites that copy.
3. **Never over someone else's entry.** An entry is the pact's when its
   command line names this tool's installed path and `--provider <p>`.
   Setup reads the entry of that name read-only: Claude Code's from
   `~/.claude.json`'s top-level `mcpServers`, Codex's from `codex mcp get
   <name> --json`, Antigravity's from the JSON key. It replaces an entry
   that is the pact's, writes when there is none, and refuses when the
   entry is someone else's unless `--replace` is given. With `--replace` it
   prints the old entry's shape only: its key names, and its command's base
   name, never a value, an argument or a URL.
4. **`forget` removes only the pact's entry** (S6.3), with `claude mcp
   remove --scope user <name>`, `codex mcp remove <name>` or the same file
   edit, and leaves any other entry of that name in place, saying so.
5. **The install doesn't write these entries.** Seam A refuses `mcpServers` in
   the install's overlay, and that ban stays (`BANNED_SETTINGS`). The owner
   runs setup, as with `gh-app` and `signet` (S12.5). The install's dry run
   prints the tool's `status` lines when `linear-app` is on the tools list.

## S7 The install, the guard, the threat model and the docs

1. **The install** adds `linear-app` to `PACT_TOOLS` and its line to the
   tools description, in the same style as signet's line: what it holds (each
   provider's Linear token in the platform's secret store, and references to
   the Linear client in Proton Pass), what it sends (the mint, through signet,
   and the MCP traffic, to Linear only), and that it needs signet. The dry run warns when `linear-app` is on the
   tools list and `signet` isn't.
2. ~~**Deny rules and the guard.**~~ **Withdrawn (d742).** The owner's words (d742), relayed by the lead: "why? what does that stop other than refreshing login? access is controlled on linear. if I don't want a human user to have access I remove them there".
   No deny rule or guard row stands in front of linear-app: a session may run
   any of its modes, `setup` and `mint` included.
3. **The threat model** gains, in `docs/threat-model.md` and
   `docs/threat-entries.json`:
   The owner narrowed this list (S12.7, d734): the two entries under `Who
   counts as you` and `Text steers a session` below are not built. The
   tool's identity and secret, and its tokens at rest, go under `What
   leaves the machine` with its controls.
   - ~~under **`Who counts as you`**~~ (not built), an entry in the shape of *App private
     key reach*: whoever holds a provider's Linear client secret mints app
     tokens that reach every public team, and writes Linear text every local
     session follows, until the owner rotates the secret in Linear. A
     steered session in any harness can read any provider's secret through
     `signet.mjs run` once the items are granted to the agents, and can
     act as another provider's app; the app named as a comment's author
     doesn't prove which provider's session wrote it. Recovery: rotate. Also
     a line beside signet's tokens at rest, in its words: linear-app's
     tokens in the key store, readable by any process running as the owner,
     and under `setup --store file` on Linux in clear text in
     `~/.local/share/the-pact-linear-app/` and in the owner's backups.
   - ~~under **`Text steers a session`**~~ (not built): a steered session can get a token by
     running the helper another way, and use it off the machine for up to 30
     days, or until the owner rotates the secret. And the everyday path:
     with `linear-app` on, a steered Codex or Antigravity session can post
     Linear text through its own connector, and later local sessions follow
     that text as the owner's. Today only Claude Code's sessions post to
     Linear. The harnesses' approval prompts are the only control, and they
     don't hold under full access, `codex exec`, auto-proceed or auto mode.
   - under **`What leaves the machine`**: with `linear-app` on, each mint
     sends the client credentials to Linear's token endpoint, and every MCP
     call sends the token to Linear's MCP endpoint. A control entry: fixed
     URLs, no redirects, the TLS check (S3.7), the output guard (S3.6), and
     `header`'s URL check (S5.1). Where they don't hold: a trusted project's
     helper command setting the checked variables inline (S5.1), and a
     proxy or extra CA in the environment (the Hardening note below).
   - under **Scope**: Linear, as the tracker the owner's root of trust
     already names.
   - a **Hardening note,** not built: a proxy or extra CA in the
     environment (`HTTPS_PROXY`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_ENV_PROXY`)
     can read the secret and tokens, as the note for `gh-app` says (PACT-194
     to cover `linear-app` too).
4. **Docs:** a new `docs/linear-app.md`, added to AGENTS.md's agent-facing
   list: setting it up; where the client, the references and the token are
   kept; what it doesn't stop (the threat-model entries above, the token's
   reach to every public team, and that a harness's own debug or MCP log may
   hold what the helper printed, as checked at T3's Test); moving over and rolling
   back (S9); turning it off; a leaked token and a leaked secret (both:
   rotate the client secret in Linear, save the new one in Proton Pass, run
   `mint` for that provider). `docs/reference.md` lists the tool.
   `docs/agents/issue-tracker.md`'s Linear section says each provider posts
   through its own Linear connector and names no token variable.
   `docs/rule-reasons.md` gains a line only if the rules file changes. This
   spec doesn't change it.
5. **Same-change duties** (AGENTS.md): `node builder/default-config.mjs`
   after the tools list changes, if the builder reads it; `node
   typecheck/check.mjs` after any script outside `gate/tests/`; `node
   docs/toc.mjs` after the docs' headings change; a dated log in `docs/log/`,
   since T3 changes the gate's install code.

## S8 Tests

All through fakes (`io`), with no network and no real store. Each backs a
claim in S10.

1. Mint (C1, C3): the signet command line is exactly S4.1's, with the
   references from `linear-app.json` and no value; the parent captures
   signet's output; a signet refusal (`125`) prints its id and the way out;
   the child refuses without both variables and removes both before the
   store write. Scope mismatch and short lifetime each revoke and store
   nothing; a good grant stores `{ token, expires_at, scopes }` and revokes
   the old token with the form body S4.5 names; a refused grant prints the
   status and a sanitized code only.
2. The no-value rule (C3): a fake token, id and secret appear in no output of
   any mode but `header`'s one line, and in no file the tool writes.
3. Renewal (C4): `header` with a token of 3 days or less prints the header
   as its only standard-output line and starts the detached mint; with no
   valid token it mints in line within its budget, and its standard output
   is still exactly one line or empty; `bridge` mints after `initialize`.
   Two minters: the lock lets one through; a stale lock is taken over.
4. Bridge (C1): each reply case in S5.2 (202, non-2xx with and without
   `id`, SSE with arrays and `[DONE]`, JSON, a body that doesn't parse, a
   line that isn't JSON); a 401 reloads, then mints once, then fails; one
   retry of a read-only method on 503 and none for `tools/call`; a redirect
   is refused; `DELETE` on end of input.
5. Entries (C5): each harness's entry is written as S6.2 says; an entry that
   isn't the pact's is refused without `--replace`; `--replace` prints no
   value from an old entry holding one in `args`, a URL and an env key; the
   Antigravity edit keeps every other key and the file's mode, refuses a
   file that doesn't parse, and keeps the first backup; a `.cmd` program that
   leads to no npm package entry and
   a `<node>` in the working folder are refused.
6. Setup (C1): it refuses anything but a reference in `--client-id` and
   `--client-secret`, refuses when signet isn't on or the provider isn't
   ready (both of S3.4's lines checked, each way), and refuses in a cloud
   session.
7. Requests (C3): `NODE_TLS_REJECT_UNAUTHORIZED=0` refuses before any
   request; `header` refuses a server URL or name other than S5.1's.
8. ~~The guard and deny rules (C6).~~ Withdrawn with S7.2 (d742).

## S9 Moving over and rolling back

1. **Moving over** (in `docs/linear-app.md`), in order:
   1. Set signet up for each provider if it isn't.
   2. Put each Linear client item where the provider agents' grants reach
      it (today's items sit in a vault the owner's own scripts read).
   3. **Rotate each app's client secret in Linear,** and save the new one
      in its Proton Pass item. This cuts off every old token, those in
      Credential Manager included (S2), so no live token is left behind.
      **Linear is down in every harness from here to step 7,** the owner's
      own connector included. If step 6 fails, S9.2 brings it back.
   4. Drop any `LINEAR_*TOKEN` variable from the owner's user environment.
   5. Turn the tool on and install.
   6. Run `setup` for each provider with the items' references and the same
      server name, with `--replace` over the owner's existing entry.
   7. Check `status`, then Reconnect each harness's connector.
   8. The owner may then delete the old Credential Manager entries and
      scripts.
2. **Rolling back:** `forget` for each provider, take `linear-app` off the
   tools list, install; restore the owner's own entries from their scripts
   or from `mcp_config.json.bak-linear-app`, rotate the client secret back
   into the owner's own item if it moved, and run the old mint scripts.
3. **Per ticket:** T1 and T2 add a tool that nothing runs until the owner
   runs setup; rolling either back is reverting its PR and running `forget`.
   T3 changes the install: rolling it back is reverting its PR and
   installing, after `forget` for each provider.

## S10 Acceptance claims

- **C1** `setup --provider <p>` with two Proton Pass references reads the
  client through signet as a provider's agent, mints a token with exactly
  the four scopes and at least 29 days left, and writes that harness's entry;
  `status` then shows all three providers, with no value. Real run: the
  owner's Windows machine at T3's Test, once the install puts the tool
  there; fakes on macOS and Linux in CI from T1.
- **C2** In each of the three harnesses, a session's Linear comment made
  through the entry setup wrote shows that provider's app as its author.
  Checked by hand by the owner on Windows at T3's Test.
- **C3** No output of the tool's own, and no file it writes, holds the
  client id, the client secret or a token, except `header`'s one line. What
  a harness logs of a helper's output is the harness's, checked at T3's
  Test and written down in the docs (S7.4). The check never uses the
  token's value: it searches the harness's logs for the text `Bearer ` and
  `Authorization`, and reports found or not found.
- **C4** A token with 3 days or less left is replaced without the owner's
  action, no connect waits past its harness's limit for it, the replaced
  token is revoked, and two minters leave one stored token.
- **C5** Setup never overwrites an entry that isn't the pact's without
  `--replace`, never prints a value from one, and `forget` never removes one.
- **C6** ~~A session's attempt to run `mint`, `setup`, `header`, `bridge`,
  `forget` or `--child-mint`, or to read the store targets, is denied with a
  way out, in all three harnesses.~~ Withdrawn with S7.2 (d742).
- **C7** The install never writes an MCP entry; seam A's ban is unchanged.

## S11 Tickets, environments and stop conditions

1. **Tickets.** Thorough: one session per ticket, each a sub-issue of
   PACT-32 with its own PR. T1 waits on the owner's answer to S12.2 (S12).
   - **T1** The key store namespace, and `linear-app.mjs`'s `setup`
     (references and the first mint only), `mint` through signet, `header`,
     `status`, `forget` (store only) and `help`, with S8.1–3, S8.6–7. C3
     and C4 by fakes. It adds `linear-app` to `PACT_MODULES.keystore` in
     `gate/install-core.mjs`, so it waits on #808 (PACT-152 T4c, open) too.
   - **T2** `bridge` (S5.2) and the three harness entries (S6), with
     S8.4–5. C5 by fakes.
   - **T3** The install, threat model entries, docs and same-change duties
     (S7). C7 (S7.2, S8.8 and C6 withdrawn in d742). It waits on #808, which
     changes `gate/install-core.mjs` too. **The real runs happen here,** at
     T3's Test, once the install puts the tool on the owner's machine (the
     pact's rules forbid copying a tool into `~/.pact` by hand): C1 and C2
     on Windows, and C3's harness-log check.
2. **Environments.** The owner's Windows machine runs C1 and C2 for real.
   macOS and Linux get the fakes in CI's `gate-macos` and `gate` jobs; their
   real runs (the store backend, the Antigravity path, the CLIs' forms) are
   deferred until a session first sets the tool up there, which runs C1
   then. That costs the Flexibility measure a real run on two platforms
   now; the business driver's cheaper-to-reverse side decides it, since the
   key store's backends are already tested there.
3. **Stop if** (and bring it to the lead): Linear grants other scopes or
   a lifetime under 29 days; Linear's MCP server refuses an app token as a
   bearer token; signet's `run` can't log in from a helper started by a
   harness; `codex mcp get --json` or `claude mcp add-json` doesn't exist
   in the installed version; the only `codex` on `PATH` is a `.cmd` file
   (an npm install on Windows) that S6.1 can't resolve; Claude Code doesn't set
   `CLAUDE_CODE_MCP_SERVER_URL` and `CLAUDE_CODE_MCP_SERVER_NAME` for a
   header helper; a harness log holds the header (then C3 changes, with the
   owner).

## S12 What needs the owner

**S12.2 blocks T1:** it decides the design, and nothing is built until you
answer it. The others go on at their written picks if they are still
unanswered when T1 starts; S12.7 and S12.8 must be answered before T3
writes the threat model.

1. **The mechanism.** The client-credentials mint that works today, not the
   harness's browser OAuth, which would act as you (first trade-off). The
   lead picked the mint.
2. **signet as the backbone, and what it costs.** The client stays in Proton
   Pass and each mint reads it through signet, as you suggested. The cost,
   in plain words:
   - **The secret's reach.** Once the Linear client items are granted to the
     agents, a session steered by text it read can fetch a client secret
     with one signet command and send it anywhere. Whoever holds it can make
     tokens that post to Linear as that app, and in this workspace your
     sessions follow what's posted there. It works until you rotate the
     secret in Linear (S7.3).
   - **The cross-provider case.** Putting each provider's item in its own
     vault doesn't stop this: signet lets the caller say which provider it
     is, so a Codex session can fetch Claude's secret and post as Claude's
     app.
   - **The presence prompt.** If your `pass-hello` path asks for Windows
     Hello (or another prompt) on each read, that prompt goes away.
   The lead's picks take this. The other way is to keep each mint in your
   own terminal, with your own `pass-hello`: sessions would then wait on you
   every 30 days.
3. **The scopes.** The working four (`read,write,issues:create,comments:create`)
   or the issue's create-only three. Create-only can't set the assignee or the
   state. The lead's session's pick: the four.
4. **The route.** The sensitive route (Thorough, security pair), as the lead
   picked.
5. **Setup, not the install, writes the harness entries.** You asked to
   "install that MCP from the pact directly into the harnesses". The install
   can't: seam A refuses `mcpServers` in what the install writes, because a
   server entry runs a program. So you run `setup` once per provider in your
   own terminal, as with `gh-app` and `signet`, and the install's dry run
   shows each provider's `status`.
6. **What "no token in any log" covers.** The tool keeps every value out of
   its own output and files (C3). Claude Code, Codex and Antigravity may
   write what a helper prints into their own debug or MCP logs; the tool
   can't stop that. T3's Test checks each harness's logs for the header
   text, never with the token's value; if one holds it, the work stops and
   comes back to you (S11.3).
7. **The threat model's changes. Answered by the owner (d734):**
   > "I think you're being too strict about who counts as me and who steers
   > a session. Everything on Linear is private. It's none of that tool's
   > business to decide what is counting as data and instruction. All of its
   > job is to just connect to Linear using an identity. Let's stop blowing
   > up the scope with your bias."
   So T3 adds no entry under `Who counts as you` or `Text steers a
   session`, and nothing on what counts as data or as instruction. The
   threat-model text covers the tool's own identity and secret: Linear
   under Scope's external providers, what leaves the machine, its
   controls, the app's identity and secret, and its tokens at rest (S7.3).
8. **Codex and Antigravity can post to Linear. Answered by the owner
   (d734): yes,** under the same words as S12.7.

## S13 Left open

1. **Decided, cheap to reverse:** `header` and `bridge` start the renewal
   themselves (S4.7). Revisit if a mint fails inside a helper.
2. A read-only provider, on `/mcp/readonly`, for a harness that should only
   read Linear.
3. Codex can send a bearer token from an environment variable
   (`bearer_token_env_var`) with no bridge. The working setup avoids it,
   since every program the harness starts would inherit the token. The spec
   keeps the bridge.
4. Behaviour-lens at Test for S4.7's timing and the lock, and S5.2's 401
   and retry handling (the unstated-lens's offer).
