# Install the pact

This how-to installs the pact: its own files into its home folder, `~/.pact`,
and the rules file, agents and default `/pact:<name>` commands into Claude Code's folder,
`~/.claude`, with its settings merged into yours. It takes about five minutes.

Read the README's [Who it's for](../README.md#who-its-for) first. The rules
are written for one person's setup, and installing them changes every
Claude Code session on your machine.

**Where these steps were tried:**

- **Windows:** a real install over an earlier one, dry run and `--apply`
  (Windows 11, Node 24), and the dry run in CI on every pull request
  (Windows Server 2025, Node 24, under Git Bash).
- **Linux:** the dry run in CI on every pull request (Ubuntu, Node 24, and
  Node 26 in `gate-node26`), and
  the gate's tests, which install into throwaway folders, in the repo's Linux
  container (`gates/tests/fixtures/linux/`).
- **macOS:** as for Linux, in CI's `gate-macos` (macOS 15 arm64).
- **`/agents` (step 6):** checked on Windows only.

<!-- toc -->

- [Before you install](#before-you-install)
- [Where the pact installs](#where-the-pact-installs)
  - [A harness description](#a-harness-description)
  - [Skill links and copies](#skill-links-and-copies)
  - [Codex's shell environment policy](#codexs-shell-environment-policy)
  - [Browser checks in behaviour-lens](#browser-checks-in-behaviour-lens)
  - [Auto mode across harnesses](#auto-mode-across-harnesses)
- [Before the first install into `~/.pact`](#before-the-first-install-into-pact)
- [1. Check the prerequisites](#1-check-the-prerequisites)
- [2. Clone the repo](#2-clone-the-repo)
- [3. Where the install keeps backups](#3-where-the-install-keeps-backups)
- [4. Run the dry run and read it](#4-run-the-dry-run-and-read-it)
- [5. Install with `--apply`](#5-install-with---apply)
  - [The pact's packages](#the-pacts-packages)
- [6. Check in a fresh session](#6-check-in-a-fresh-session)
- [Install by prompt](#install-by-prompt)
- [Updating later](#updating-later)
- [Install from a release](#install-from-a-release)
  - [Test the latest main](#test-the-latest-main)
  - [Older install records](#older-install-records)
- [The auto-compact window and its hooks](#the-auto-compact-window-and-its-hooks)
- [The usage hook](#the-usage-hook)
- [The guard across harnesses](#the-guard-across-harnesses)
  - [When the guard blocks every call](#when-the-guard-blocks-every-call)
- [What Antigravity doesn't do](#what-antigravity-doesnt-do)
- [Roll back to an older version](#roll-back-to-an-older-version)
  - [Roll back to a release](#roll-back-to-a-release)
- [Known limits](#known-limits)
- [Undo an apply](#undo-an-apply)
  - [What a backup can list](#what-a-backup-can-list)

<!-- /toc -->

## Before you install

The rules reach beyond your machine in two ways. Decide on each before you
install, because the install copies the rules as your clone's last commit
holds them:

- **They keep the work's record where your project keeps it,** often an issue
  tracker. A session reads tiers, approvals and decisions there. The pact carries no rule on whose
  text counts there: it leaves that to judgment. Before you use the rules on
  a tracker where others can comment, keep that tracker private, or write
  your own rule into the repo's `AGENTS.md` or a doc it points to, as this repo does.
- **Review reports, security findings included, go to the work's record** word
  for word, so choose its visibility knowing that.

[The threat model](threat-model.md) says what the pact accepts and what is
still open. Read it before you decide.

Where the dry run asks for "the owner's go-ahead", the owner is you.

## Where the pact installs

`~` is your home folder. `~/.pact` holds the pact's own files: your
configuration (`config.json`, `blocks/`), installed workflow playbooks
(`workflows/`), the builder file, presets, page and
kit, the review procedure, the tools, the hook, your pins, the compaction
hand-offs (`handoffs/`), the install record (`install.json`), the backups,
and the npm packages the pact's tools and hooks import (`deps/`; see
[The pact's packages](#the-pacts-packages)).
`~/.claude` holds only what Claude Code reads there. No environment variable
moves `~/.pact`.

A **harness** is a program the rules install into. The pact knows three, in
[`harnesses/known.json`](../harnesses/known.json): `claude` (Claude Code),
`codex` and `antigravity`. The install writes each one's rules and agents.
[Skills](#skill-links-and-copies) give Codex and Antigravity the commands, and
[the guard](#the-guard-across-harnesses) adds a hook to those two, and to
Claude Code's `settings.json` when `signet` or `agent-identity` is on.
[`harnesses/verified.json`](../harnesses/verified.json) says when each
harness's capabilities were last verified, and against what evidence. Its
`parts` say which parts of the install each harness was seen to take, and which
are unproved or missing there.

- **Detection.** A known harness is found when its `detect` folder exists
  (`~/.claude`, `~/.codex`, `~/.gemini/config`).
- **The install list.** The `harnesses` key of `~/.pact/config.json` names who
  is installed into, as `"harnesses": {"install": ["claude"]}`. With no list,
  every found known harness is in, unless its description sets
  `defaultInstall` to `false`; your own harness is in only when the list names
  it. A harness the last install recorded stays in when its folder is gone, with
  a warning.
- **Taking one out.** Leave it out of the list: the next apply removes every
  file and settings entry the record holds for it, after backing them up. An
  empty list removes everything the pact installed.
- **Models.** An entry under `harnesses.own` with a known id may set `models`,
  the three its rules name, and `agentModels`, a model per agent, `*` for the
  rest. An agent's file or setting that names a model outright wins over both.
- **Antigravity's agents** hold no model line unless you give one a model of its
  own, because Antigravity ignores the model a session names for an agent whose
  file has one. Its rules tell the
  session instead, in one line after the models line, which model and effort to
  name when it starts each agent. The line uses Antigravity's display names,
  from `agentModelNames`. An agent whose model has no name there is left out of
  the line and runs on the session's model, and the dry run says so. An agent
  with its own `agentModels` value, or a model named outright, keeps it in its
  file and is left out too. An own harness in Antigravity's agent format that
  names `models` works the same way.
- **Models named outright.**
  A model your agents or tables name outright, such as `opus`, is written as it
  is in every harness, and the dry run warns for each other harness that may not
  have it. In a table it warns only for a Claude name written like `Opus` or as
  a full `claude-…` id. Your own model names go into the rules and agent files,
  which sessions read and may quote, so the dry run says so without printing
  them.
- **Efforts.** `efforts` lists the efforts an `<effort>` model takes. An agent
  whose effort the harness doesn't take gets the nearest lower one it does, or
  its lowest, with a warning. A tier-table cell at such an effort stays as
  written, with a warning. A cell can give one harness its own effort in
  brackets, as in
  `executor model, medium (claude: low, codex: medium, antigravity: high)`:
  each name is a harness's id, known or your own, given once. The
  first effort is for a harness the cell doesn't name; the default's build cells
  name all three known ones, so there it is for one you add. When a table names a harness, that
  harness's rules tell the session, after the models line, to take the effort in
  the brackets. A tier table can have a Light column, for the stages a workflow runs on the
  light model; the default's has none. A name no harness has gets a warning when it
  stands in a table saved as text, and is refused in the `sensitive` key and by
  a Scriptorium save. An `agentModels` key that names no pact agent warns.
  Refusals: `harness-shape`, and `agent-effort` for an agent file with no valid
  effort.
- **What each harness receives.**
  - *Claude Code* gets the agents as they are, with each role turned into a model.
  - *Codex* gets each agent as a TOML file. The tool list is dropped, since Codex
    can't hold an agent to one. Apps, plugins, memories and the
    permission-request tool are turned off, and the instructions open by saying to
    read only through shell commands that only read.
  - *Antigravity* gets the agents with its own names for the tools it has. Its
    read-only agents search through the pact's own server, since Antigravity has
    no search tool ([what Antigravity doesn't do](#what-antigravity-doesnt-do)). An agent that omits `tools:` and restricts via `disallowedTools:` gets
    the read and shell tools not disallowed. Claude MCP allowlist entries
    (`ToolSearch`, `mcp__*`) are omitted without warning because Antigravity
    subagents inherit configured MCP servers via `call_mcp_tool`. Any other tool
    it has no name for is dropped with a warning. The effort line is dropped
    too, without one, and so is a model line that names a role: "Antigravity's
    agents" above says where its model goes.
- **Your own harness** goes under `harnesses.own`, as a description with the
  fields [below](#a-harness-description). It gets the
  cleaner's line in its rules only when it lists `cleaner` in `capabilities`.
  A description the pact can't take
  refuses (`harness-id`, `harness-format`, `harness-path`,
  `harness-shape`, `harness-field`).

### A harness description

| Field | What it holds |
| --- | --- |
| `id` | a lower-case letter, then up to 31 more letters, digits or dashes; not `pact` or `skills` |
| `name` | one line, at most 64 characters |
| `detect` | the folder whose presence means the harness is here |
| `rules` | `path`, a `.md` file; optional `cap`, the most bytes the rules may take, and `sharedCap`, a limit your project files share |
| `agents` | `dir` and `format`: `claude-md`, `codex-toml` or `antigravity-md` |
| `skills`, `commands` | `dir` |
| `hooks` | `file`, a `.json` file, and `format`: `claude`, `codex` or `antigravity` |
| `models` | `planning`, `executor` and an optional `light`, each one word; `<effort>` may appear once in it |
| `agentModels` | a model per agent name, `*` for the rest; never with `<effort>` |
| `agentModelNames` | for a harness in Antigravity's agent format, the display name of each model an agent may take: the model as one word, its `<effort>` filled in, and a name of one line, at most 128 characters, with no backtick |
| `efforts` | some of `low`, `medium`, `high`, `xhigh`, `max`, in that order; all five when absent |
| `defaultInstall` | `false` keeps a detected harness out until the list names it |
| `capabilities` | what the install may rely on, below |

A harness of your own needs `id`, `name`, `detect` and `rules`. Every path is `~/…` or
a full path under your home folder, outside `~/.pact`, any git work tree and any
secret store. An entry with a known id replaces that harness's fields one by one,
and the dry run warns with each field's name. `agentModels` and
`agentModelNames` go over the known ones name by name, and `efforts` replaces the list whole.

| Capability | What it means |
| --- | --- |
| `subagents` | it can start a lens as an agent; without it, the rules say to run each lens in a separate session |
| `tool-limits` | an agent file can take tools away; without it, the rules call for the tree check |
| `cleaner` | the rules carry the cleaner's line |
| `archive` | a session can be archived, which `finis` does |
| `explicit-skills` | a skill can be kept from the model's own use |
| `skill-copies` | it finds no linked skill folder, so skills are copied |
| `skill-copies-posix` | it finds a linked skill folder on Windows, and no one has seen it do so on macOS or Linux, so skills are linked on Windows and copied on macOS and Linux |
| `native-rules`, `settings-env`, `hook-ask`, `hook-trust` | they describe the harness only; nothing reads them |

### Skill links and copies

Codex and Antigravity get each command that is on as a skill. The pact keeps the
skill in `~/.pact/skills/pact-<name>`. In Codex's skills folder
(`~/.agents/skills`) `pact-<name>` is a link to it: a directory junction on
Windows, a symlink elsewhere. In Antigravity's
(`~/.gemini/config/skills`) it is the same junction on Windows, which needs
Antigravity 1.6.2 or later. On macOS and Linux the apply copies the folder's
files there, since no one has seen Antigravity list a linked folder on either.
On Windows, a copy an older install made becomes a link at the next install, if
it holds nothing but the pact's unchanged files. The dry run lists each link it makes or
removes. Where no link can be made, it warns, and the apply copies the files
instead. A folder of yours with a skill's name is left as it is,
listed under `Yours, left as is:`. A link the pact made that you have since
replaced is drift. The install removes only the links and copied folders that
its record lists.

### Codex's shell environment policy

The install leaves `shell_environment_policy` in `~/.codex/config.toml` to
you, so the shells Codex starts get every variable Codex was started with, as
agents working in a project need, with one exception: with `agent-identity`
on, Codex taken and its gh-app-auth config in place, it writes the agent
identity's twelve keys into the `[shell_environment_policy.set]` table, as
[agent identity](agent-identity.md) says: `GIT_CONFIG_GLOBAL`,
`GIT_TERMINAL_PROMPT`, `GCM_INTERACTIVE`, `GIT_ASKPASS`,
`GIT_CONFIG_COUNT` and `GIT_CONFIG_PARAMETERS` (all three empty),
`GH_CONFIG_DIR`, the four token keys (empty) and `GH_APP_AUTH_CONFIG`. It
also writes `allow_login_shell =
false` at the top of the file, before its first table, so Codex starts no
login shell and PowerShell runs with `-NoProfile`: no profile then runs after
these keys. Your shells in Codex stop loading your login profile, so a `PATH`
entry or variable you set only there is gone from them.

- **A login profile would win.** A login shell's profile (`.zprofile`,
  `.bash_profile`, a PowerShell profile) runs after these values. One that
  exports a token key, `GH_CONFIG_DIR` or `GIT_CONFIG_GLOBAL` overrides
  them; hence `allow_login_shell = false`. A later config layer can still turn
  it back on: the guard denies every call while a project's own
  `.codex/config.toml` sets the shell's environment, but doesn't read a `-c`
  override or a profile on Codex's command line.
- **Only the table, only these keys.** The install adds its keys after the
  table's last entry, or as a new table at the end of the file, and keeps
  every other byte and the file's mode. It records each key with its value.
  Turning `agent-identity` off removes only a recorded key still at its
  recorded value, and a table left empty. An older install's `PATH` and
  `PACT_GH_PROVIDER` keys go the same way on the next apply. Your own `allow_login_shell =
  false` stays yours: not recorded, and left on off.
- **It refuses** with a `NEXT:` line, naming the key and never its value: when
  you already set one of the twelve keys there, or another `GH_APP_*` key, when your
  `include_only`, or an `"include"` entry in your
  `[shell_environment_policy.filters]`, would drop one, when
  `allow_login_shell` is set to anything but `false`, when you set that table some other way
  (dotted keys or an inline table), when a value holds a quote or a control
  character, and when the file isn't TOML it can follow.

An earlier install may have put the pact's
line first in that file, ending
`# the pact: secret-named variables stay out of the shells Codex starts`.
While the record marks it, the next apply removes that line alone, with a
backup; a line you changed stays.

### Browser checks in behaviour-lens

`behaviour-lens` checks browser claims in a real browser across all three
harnesses: first through whatever browser testing tools are available in the
harness — such as a configured browser MCP server (for example Chrome DevTools
or Playwright MCP) or a built-in browser tool where the surface exposes one —
then through a local browser runner already installed on the machine (such as
project Playwright or headless Chrome/Chromium) using an isolated temporary
profile outside the repository worktree. If neither is available, or verifying
the claim needs outside network access, it marks the claim `not run` with the
exact missing tool rather than dropping it silently.

In Claude Code, `behaviour-lens` omits `tools:` and uses `disallowedTools:`
(`Write`, `Edit`, `NotebookEdit`, `Agent`) so it inherits any browser MCP
server configured in the session without tying the lens to specific server
names. In Codex and Antigravity, subagents inherit configured MCP servers
automatically.

To wire up a browser MCP server (such as Chrome DevTools MCP or Playwright
MCP):

- **Install a pinned version outside project directories** (for example
  `npm install -g <package>@<exact-version>` or into a user-owned folder) and
  point the harness MCP config at the installed binary path (`.cmd` on Windows
  where JSON configs need it). Avoid launching `npx` from a repository working
  directory, where a cloned repo's `.npmrc` can hijack package resolution.
- **Configure at user scope only** — never in a cloned repo's `.mcp.json` or
  project `.codex/config.toml`:
  - *Claude Code:* `claude mcp add -s user <name> -- <binary> --isolated`
  - *Codex:* `codex mcp add <name> -- <binary> --isolated` (stored in
    `~/.codex/config.toml`; Codex subagents inherit `[mcp_servers.*]` even with
    `plugins = false` and `apps = false`).
  - *Antigravity:* `agy mcp add` or `~/.gemini/config/mcp_config.json`
    (Antigravity subagents inherit configured MCP servers via `call_mcp_tool`;
    Antigravity's `chrome-devtools-plugin` ships skills only and needs an MCP
    server entry to expose browser tools).
- **Use `--isolated` and never attach to a personal browser.** Do not pass
  `--autoConnect` or `--browserUrl` pointed at your daily logged-in browser
  profile: omitting `--isolated` exposes open tabs, cookies, and network
  headers to the page under test and the lens, and in Codex read-only MCP tools
  bypass approval prompts even under `approval_policy = "on-request"`.

### Auto mode across harnesses

The pact's install turns on auto mode for Claude Code alone; Codex and
Antigravity leave approval and execution mode to you:

- **Claude Code:** set automatically by the install in `~/.claude/settings.json`
  (`permissions.defaultMode` set to `auto`, `skipAutoPermissionPrompt` set to
  `true`). Claude Code's classifier weighs calls outside its built-in guards.
- **Codex:** not set by the install. For the closest equivalent, set in
  `~/.codex/config.toml`:

  ```toml
  sandbox_mode = "workspace-write"
  approval_policy = "on-request"
  approvals_reviewer = "auto_review"
  ```

  `approvals_reviewer = "auto_review"` routes eligible approval prompts through
  Codex's automatic review subagent (`approval_policy = "never"` skips prompts
  with no reviewer). `workspace-write` limits automatic writes to the workspace
  root, so pact steps that write outside the repo (such as `poster.mjs` scratch
  files or worktrees outside the workspace) prompt for review unless covered by
  `writable_roots`. Scope `writable_roots` only to a dedicated scratch or
  worktrees folder — never add `~`, `~/.pact`, `~/.codex`, `~/.claude`, or
  `~/.gemini`, which would let a steered session change pact guards or harness
  settings without prompting. When `auto-compact-window` is on and Codex is
  taken, the install adds only `~/.pact/handoffs` (never `~/.pact`) to
  `[sandbox_workspace_write].writable_roots` so sandboxed sessions can update
  their hand-off notes without prompting.
- **Antigravity:** not set by the install.
  - *CLI (`agy`):* set `"agentMode": "auto"` in
    `~/.gemini/antigravity-cli/settings.json`, pass `--mode=auto`, or switch
    with `Shift+Tab` or `/config` (auto-approves workspace edits and
    sandbox-safe commands while pausing on riskier actions; managed Google
    Workspace and Enterprise accounts may restrict Auto mode). Avoid
    `--dangerously-skip-permissions` unless you want no safety prompts.
  - *App:* choose **Auto** (or `proceed-in-sandbox` under Tool Execution
    Policy) in **Settings** (global or per-project). Avoid `always-proceed`
    unless you want no safety prompts.
  - *Terminal sandbox access for `node` and pact tools:* when Antigravity is
    taken, the install keeps the terminal sandbox on with read-only access: on
    Windows it grants `*S-1-15-2-1` RX-only ACLs on `~/.pact/tools`,
    `~/.pact/deps`, `~/.pact/deps-load.mjs`, and `node`'s resolved install
    folder (or `node.exe` alone when its folder is unsafe), with traverse-only
    `(X)` on `~/.pact` and intermediate folders; on Linux and macOS it writes
    scoped `read_file(...)` entries into `~/.gemini/config/config.json` and
    `~/.gemini/antigravity-cli/settings.json` (and
    removes them when Antigravity is removed from taken harnesses). No
    unsandboxed grant is added, and `signet.mjs run` stays inside the sandbox.

Automatic approval modes (`auto`, `auto_review`, `proceed-in-sandbox`) carry
the same residual risk as Claude Code's auto mode: a steered session can act
before you see it ([threat model](threat-model.md)).

## Before the first install into `~/.pact`

This is for a machine with an install from before `~/.pact`, whose files sit
under `~/.claude`. The pact migrates nothing, and reads none of the old paths.
Do it yourself, once, in one sitting, straight before the apply, with no other
session running:

1. If `agent-identity` is on, set it to `false` in
   `~/.claude/pact/config.json` and apply with the old install, as
   [Turning it off](agent-identity.md#turning-it-off) says, so no session pushes
   through a gitconfig that has moved.
2. Move `config.json`, `blocks/`, `builder.json` and `builder.json.bak`,
   `presets/`, `github.json`, the `gh-app-*.gitconfig` files and
   `handoff/` (to `handoffs/`) from `~/.claude/pact/` to `~/.pact/`. Delete the
   old page, `~/.claude/pact/scriptorium.html`: it holds your configuration.
3. In `~/.claude/settings.json`, take out the pact's entries: each rule the old
   record, `~/.claude/.pact-install.json`, lists under a key ending
   `Deny` or `Ask`, the `env` keys under `identityEnv`,
   `autoCompactWindow`, the hooks that call `pact/hooks/compact-handoff.mjs`,
   `permissions.defaultMode` and `skipAutoPermissionPrompt` (the next install
   sets the last two again, and records them). Then delete each file the record
   lists under `~/.claude`, and the record itself.
4. Copy any lines of your own in `~/.codex/AGENTS.md` and
   `~/.gemini/AGENTS.md` into a configuration block.
5. Rewrite every replaced part of your configuration that names a model in role
   terms (planning, executor, light), through Scriptorium or by hand.
6. Move your hand copies of the pact into `~/.pact/backups/hand-copies/`:
   `~/.gemini/config/plugins/the-pact/`, the whole `~/.codex/AGENTS.md`, and
   `~/.gemini/AGENTS.md` if it exists. The pact owns those files from here.
7. Run the dry run. A `WARN:` that a rules file exists and the record does not
   list it marks a copy step 3 or 6 missed.
8. After the apply, and any sessions that push with your own credentials, set
   `agent-identity` to `true` in `~/.pact/config.json`, run the dry run, run
   the gh-app-auth setup it prints for each provider, as
   [Setting it up](agent-identity.md#setting-it-up) says, and apply again.

Backups under `~/.claude/pact/backups/` stay where they are. Never sync, share
or commit that folder either.

## 1. Check the prerequisites

You need:

- **Claude Code.**
- **Node 24.15 or later, with its own npm 10 or later.** The install script is a
  Node script, and refuses an older Node. It installs the pact's packages with
  the npm that came with that Node, found beside it, never one on `PATH`.
  Node 25 installs too, but three of those packages don't list it as supported.
- **git.** The install reads the clone's committed files through git.
- **GitHub CLI (`gh`), signed in as you,** only with `agent-identity` on: the
  apply installs gh-app-auth with it ([agent identity](agent-identity.md)).

See the README's [Depends on](../README.md#depends-on) for what the rules
themselves expect, such as the models they name and the optional skills.

## 2. Clone the repo

```sh
git clone https://github.com/mephistopheles4/the-pact.git
cd the-pact
```

Run every later step from this folder, the repo root. The install copies from
the clone's last commit, never from files you have changed but not committed.
So commit any edit you make to the rules before step 4.

## 3. Where the install keeps backups

Every `--apply` first copies what it will replace into
`~/.pact/backups/<name>/`, where `<name>` is the time in UTC and the
commit the apply installs, such as `20261018T143005123Z-addaa8a`; the backup
holds your files from before that commit. It copies each file it
overwrites or deletes, each settings file it merges into, and the
install record. A `manifest.json` lists each copy with its SHA-256, and each
file the apply adds as `absent`, so [Undo an apply](#undo-an-apply) can put
everything back. If the copy can't be made in full, the apply refuses and
changes nothing. An agent of yours that shares a pact agent's name is left as
it is, and so is a pact agent you edit after an install: the pact manages only
the agent files it wrote and still holds as it wrote them.

- **An install from before backups has none,** so keep your own copies of `~/.claude/CLAUDE.md`,
  `~/.claude/settings.json` and `~/.claude/agents/` until you are sure you won't
  uninstall: no backup holds the files your first install replaced.
- **Every apply takes one,** an apply with nothing to do included. The
  install keeps the ten newest, and each backup taken with no install record
  before it, such as your first install's, until you delete it. So ten applies
  push out an older backup: copy aside one you mean to keep.
- **With agent-identity on,** a backup also covers the files the identity step
  writes after the install. The step can write one through a link, which a
  backup never copies: a dry-run `NOTE:` names such a file. It is no reason to
  stop; keep a copy of your own if you may want it back.
- **The copies are plain and unencrypted.** Your settings file can hold API
  keys, and so can lines of your own in an agent gitconfig, or a gh-app-auth
  config whose key isn't in the keyring; the keyring itself is never copied.
  A key you rotate stays in the old copies until they are pruned or
  you delete them. They take your system's default modes, and on Windows the
  `~/.pact` folder's access list (out of scope: they stay on your machine; see
  the [threat model](threat-model.md#scope)'s Scope).
- **Never sync, share or commit the backups folder.** Any copy you make
  yourself, a backup copied aside or your own copies from before backups,
  belongs outside the clone and any synced or shared folder, readable only by
  you, and deleted once you are sure of the install.
- **The prune leaves some entries alone:** a backup named later than the
  newest apply's, and anything it doesn't recognise as a backup. Each may hold
  a copy of your settings until you delete it. The dry run counts the entries
  it doesn't recognise, and the apply warns of the backups named later.
- **To delete backups,** delete their folders under `~/.pact/backups/`
  yourself, or the whole folder once you are sure of the install.

## 4. Run the dry run and read it

In PowerShell:

```powershell
$env:NODE_OPTIONS = $null; node gates/install.mjs
```

In a POSIX shell:

```sh
env -u NODE_OPTIONS node gates/install.mjs
```

`--home <path>` installs under another home folder, for tests and CI; the release
command takes it too. It must be a full local path outside any git work tree.
Nothing else moves a harness's folders: the install reads no `CODEX_HOME` or
`CLAUDE_CONFIG_DIR`.

With no option, the script writes nothing in your home folder. It
still runs code from your clone, with your rights: the install script and the
pact's check. So run it only on a clone you trust. It checks the committed files and prints what an install would do. Read these
parts:

- **`Install from commit …`.** The commit it would install. Compare it with
  the commit the repository page shows.
- **`Packages: …`.** The npm beside this Node, the registry it would fetch
  from (its origin only, since a path can hold a token), and whether it ran from npm's cache only or with `--fetch`; then
  whether `~/.pact/deps/node_modules` is up to date or will be installed. See
  [The pact's packages](#the-pacts-packages).
- **`Check: passed on commit …`.** If the check fails, the script refuses and
  installs nothing.
- **`Not checked: what the pact's files say.`** The check covers install
  mechanics only: what each file is, where it goes, and that it is clean
  text. Read the pact's files as you would any skill you install.
- **`Harnesses:`.** Each harness, in or out, and whether it was found. The
  parts from `Drift:` to `settings.json:` then come in blocks: `== pact home
  (.pact) ==` for the pact's own files, then one per harness. Those from
  `Backup:` on print once. A harness you described with hooks
  gets `guards unverified for <id>`. Refusals here:
  - `rules-cap`: the rendered rules are larger than the harness takes
    (Antigravity 24,000 bytes, or the `cap` or `sharedCap` you gave a harness
    you described). Above half of a `sharedCap`, the limit your project files
    share, the dry run warns.
  - `harness-unknown`: `harnesses.install` names a harness nothing describes.
  - `harness-gone`: the last install's record lists a harness your configuration
    no longer describes. Describe it again, or write an install list that leaves
    it out.
  - `agent-toml`: an agent's text holds `'''`, which a Codex file can't carry.
  - `agent-tools`: an agent would reach Antigravity with no tools, or without a
    read tool it asks for.
- **`Drift:`.** On a later install, the number of installed files and
  settings entries changed since the last one. If it isn't 0, stop: `--apply` refuses, and you
  would lose those edits. On a first install it is 0. A file whose line endings
  alone changed, as a git clone on Windows can do, isn't drift: the apply
  writes the pact's own bytes back. An entry the apply
  removes anyway, such as the old `gh` shim's `PATH` in `settings.json`,
  isn't drift once you have taken it out.
- **`Overwrite:`, `Add:` and `Delete:`.** The files `--apply` would replace,
  create and remove. On a first install, a rules file you already have, such as
  your own `~/.claude/CLAUDE.md`, is listed with a `WARN`, and `--apply`
  refuses until you move it out of the way: the pact owns the whole file, so put
  your own text in your configuration. After an install from before `~/.pact`,
  do [the one-time removal](#before-the-first-install-into-pact) instead.
  `Delete` lists only files an earlier pact install put there, or, on a first
  install, an agent named `builder`, `spec-builder` or `security-builder`,
  which older pact versions shipped.
- **`Yours, left as is:`.** Agent files the pact leaves alone: one it didn't
  write, such as your own agent with a pact agent's name, or one it wrote
  that you have changed since, in more than its line endings. The install never
  overwrites, deletes or records them, and a changed pact agent is not drift. Delete your file to
  get the pact's back at the next install.
- **A retired agent's name.** The pact retired `good-enough-lens`, and
  three warnings name it, each with fixed words and never your text:
  - `WARN: agents/good-enough-lens.md is named for good-enough-lens, an
    agent the pact retired; ...` appears on every dry run while that file is in
    your agents folder and the install isn't deleting it. The file isn't the
    pact's, so the install leaves it as is. Delete it yourself, or keep it;
  - `WARN: the user configuration's <part> block names good-enough-lens ...`
    names the part whose edit block still holds the name, as a whole word.
    Take the name out, and where it sat in the spec pair of a workflow or
    lenses block, put `unstated-lens` in its place, as the pact's own Design
    row reads;
  - `WARN: the project configuration's qualities list names good-enough-lens
    ...` is the same for a project's own qualities list.

  The install goes ahead on all three. A configuration whose `agents` key sets
  the retired lens is different: the render refuses it, and the message says to
  remove the key.
- **`settings.json:`.** What the merge into `~/.claude/settings.json` would
  change. Your other keys stay. The merge:
  - turns on auto mode (`permissions.defaultMode` set to `auto`) and skips its
    opt-in prompt (`skipAutoPermissionPrompt`). To keep auto mode off, set
    `defaultMode` back after the install. Every later `--apply` sets it to
    `auto` again, and its dry run warns you first. Neither key counts as drift,
    and taking Claude Code out removes each one the install set, unless you have
    changed its value. For Codex and Antigravity, see
    [Auto mode across harnesses](#auto-mode-across-harnesses);
  - takes out the ask rules (`permissions.ask`) an older pact added. The
    pact sets no ask rules, bar two exceptions: the cleaner's four,
    added only while the cleaner is on, and `mcp__terminal__run_in_terminal`,
    added while Claude Code is in, so Claude Code asks before an agent types a
    line into your own terminal tab (ADR 0194). Taking Claude Code out removes
    it unless you wrote the same rule yourself. Claude Code guards its own folder and
    `~/.claude.json`, and in auto mode its classifier weighs the rest. The
    dry run's `- permissions.ask:` lines name each rule it removes, matched
    exactly, and a `NOTE:` line counts them (the cleaner's ask rules print
    the same kind of line when you turn the cleaner off, and the `NOTE:` line
    does not count them). A rule of your own that only looks like one stays. Every install removes these exact strings again, so
    a rule you want back must differ from the listed text. The install's apply, a `gh` command on rulesets or branch
    protection, and a dry run that writes to a review folder never prompt
    you;
  - sets `autoCompactWindow` while `auto-compact-window` is on, and merges the
    pact's hook entries by key: five with the window on, two with only a usage
    line set. The `auto-compact-window:` and `usage-pause:` blocks print under
    this one, then a line for each hook event added, updated or removed (see
    the next section).
- **`Backup: <n> file(s) to copy into .pact/backups/ before the first write`.**
  What `--apply` copies first (step 3), ending `(settings.json included)` when
  the merge writes your settings. The dry run doesn't preview the prune: it
  doesn't say which old backups the apply will remove (step 3). A `NOTE:` before
  it names each file the backup leaves out, one the agent-identity step reaches
  through a link. Three warnings
  may follow it:
  - `WARN: .pact/backups holds <n> leftover staging folder(s) ...` names what
    an apply that stopped mid-backup left. Each may hold a copy of your
    settings: check it and delete it, since `--apply` refuses while one is
    there;
  - `WARN: .pact/backups holds <n> entry(ies) the install does not recognise as
    backups; ...` counts what the prune leaves as it is;
  - `WARN: .pact/backups is not a plain folder: ...` says a link, a file or
    another reparse point sits where the backups go. `--apply` refuses until
    you move it out of the way.
- **`Configuration:`.** With no `~/.pact/config.json` of your own,
  the pact's default configuration renders: Level 3 · Full, the builder's
  shipped preset. The block names it with its digest, the rendered hash the
  apply command carries, and a `WARN` line per part it edits. If
  the last install had your own configuration and the file is gone now, a
  line says so. To keep the pact's own text instead, write a configuration of
  your own: `{"schema": 1}` alone renders the pact's text with only the
  configuration notice added. If you do have one, it is used whole, never
  mixed with the default, unless it holds `"base": "default"`: then each
  part, `sensitive` key or workflow your file leaves alone comes from the
  default, read beside it, so a later change to the default reaches you, and
  a block line names the base with each of its block files. With a tier table
  of your own and the default's workflow, the two tables can name different
  efforts; a save from the Scriptorium writes both. The block lists
  each setting and edit, `WARN` lines naming whether each comes from you or
  from the base, and a rendered hash the apply command carries. A `NOTE:`
  line names any block of yours that is the default's byte for byte: the
  default's later changes don't reach it until you save from the
  Scriptorium, which drops it so the part follows the default. A project install never takes the
  default. The default's workflow names skills on the stages only. Its
  `sensitive` key holds the pact's own list and route, with Antigravity
  building at high. It names no skill sources, so the dry run shows
  no `skills:` block and nothing is fetched. A session uses a skill only if
  you installed it, or if a repo you work in carries one of that name.
- **`WARN: SECURITY DEFAULTS:`.** Shown before every other warning when your
  configuration, or the pact's default in its place, edits any of the six parts Scriptorium builds that set
  security defaults: `tiers`, `sensitive`, `workflow`, `lenses`, `qualities`
  or `cost-limits`. They hold the tier table, what Claude looks for as
  sensitive work and the route it recommends, the workflow table with the
  lenses offered at each stage, the lens roster, the qualities with the
  lenses that check them and what each answers to, and the cost limits.
  A `NOTE:` line follows it when you edit `qualities` and the table has no
  Enough column: the shipped cost rows then reach no quality's lenses, so
  they limit the review itself, Hardening at 0 included, so no lens builds a
  guard that the rule "A guard names its attacker" leaves out.
  The `sensitive` key counts as an edit to that part. The line names the parts you edit and says whether your configuration
  changed since the last install. Read those parts in the rendered rules file and work file,
  and the sensitive-work list and the other workflow changes in
  `config.diff` (`--review-folder` writes all three out), before you install. Only your home
  configuration may edit them; a project's `.claude/pact-config.json` may
  edit no part. A project may hold its own `qualities` list, which takes the
  place of yours in that repo, and with it its own `costLimits` list, which
  takes the place of your cost limits there; its dry run leads with a `WARN:
  SECURITY DEFAULTS:` line saying so, with the row count of each. Every
  harness reads a project's settings: how, and how to remove them, is under
  Project install in [installing, for agents](agents/install.md#changes-here-reach-every-project).
  A project with its own `qualities` and no `costLimits` gets a `NOTE:` line
  after it: none of its qualities names your cost limits, so they limit the
  review itself there. Each quality
  row may carry `enough`, its level (one line, no middle dot, since the Enough cell joins the level and each `enoughCosts` name with it)
  and `enoughCosts`, and an `enoughCosts` name must
  find a cost row in that project's own `costLimits`. A cost row holds `cost`,
  and may hold `counted`, `limit` and `atLimit`, each one line of text with no
  bar, and the cost holds no middle dot either, since that joins the Enough
  cell; names match ignoring case and surrounding space. A cost row that no
  quality's Enough cell names, by its `enough` level or an `enoughCosts` name, limits the review itself in that
  repo, and gets one `NOTE:` line under the dry run's `Project:` heading,
  naming such rows by position; the install goes ahead. A project's `costLimits`
  refuses without its `qualities`, and an `acceptedRisks` key is refused as
  any other key is: accepted threat classes live only in a threat model.
- **`Commands:`.** The pact's commands, `/pact:help`, `/pact:scriptorium`,
  `/pact:scry`, `/pact:finis`, `/pact:decipher`, `/pact:trace`, `/pact:banish`,
  `/pact:chronicle`, `/pact:inscribe`, `/pact:winnow`, `/pact:augur`, and `/pact:make-it-so`, each `on`, `off`, or `(not in this commit)`.
  `/pact:scriptorium` reads `on, always: part of the pact, with the builder kit under .pact/builder/`:
  it builds your own Scriptorium page and always installs. The other ten default
  commands install automatically (`on (default)`) unless listed in `commandsOff`
  in `~/.pact/config.json` (for example `"commandsOff": ["banish"]`). `/pact:make-it-so`
  stays off unless listed in `commands` (`"commands": ["make-it-so"]`), and gets
  a `WARN` line when enabled naming `commands/pact/make-it-so.md` and `pact-make-it-so`.
  A `commands` list that still names `scriptorium` gets a `NOTE` asking you to
  take it out, since an older pact refuses it; an existing config with `commands`
  and no `commandsOff` also gets a `NOTE` naming the default commands now installed.
  The install refuses, naming the path inside your home folder:
  - **A same-named skill.** Anything at `~/.claude/skills/pact-<name>`, a folder, a
    file or a link, for a command that is on. Claude Code would run that
    skill in place of `/pact:<name>`. Rename or move it, add `<name>` to
    `commandsOff` (for a default command), or take `<name>` out of `commands`
    (for `make-it-so`). The install only checks that the path exists; it never reads,
    lists or changes your skills.
  - **Your own file at the command's path.** A `~/.claude/commands/pact/<name>.md`
    the last install's record doesn't list. The pact didn't put it there, so
    it never overwrites it. Move it, add `<name>` to `commandsOff`, or take the
    name out of `commands`.
  - **A bad list.** A `commands` value that is not a list of pact command
    names, each once; a `commandsOff` value that is not a list of disableable
    default commands (not `scriptorium` or `make-it-so`), each once; or any
    name listed in both `commands` and `commandsOff`. A project's
    `.claude/pact-config.json` may hold neither `commands` nor `commandsOff`.
  - **A command this commit doesn't hold.** A name the block marks
    `(not in this commit)` refuses. Leave it out of the list until a commit
    ships it.
- **`Tools:`.** The pact's own tools, such as the poster and the cleaner, each `on` or
  `off`, and `(not in this commit)` for one the commit doesn't hold. A tool
  is off unless you turn it on: list its name in the `tools` key of
  `~/.pact/config.json`, as `"tools": ["poster"]`, or tick it under
  Pact tools in the builder's Settings. A preset or a shared builder file
  never turns one on. Each tool that is on gets a `WARN` line, word for word:

  ```text
    WARN: the user configuration turns on the pact tool poster; it installs to .pact/tools/poster.mjs and posts and edits on GitHub as your gh account. Permission rules on gh commands don't see its calls, and its scan is a backstop, not a guarantee.
    WARN: the user configuration turns on the pact tool cleaner; it installs to .pact/tools/cleaner.mjs and removes worktrees and local branches in the repository it runs in, and stops a finished background session in a worktree it removes. Its deny rules on raw removal commands are a speed bump, not a gate.
    WARN: the user configuration turns on the pact tool signet; it installs to .pact/tools/signet.mjs and runs Proton Pass's CLI or 1Password's for each provider, as you set each one up, with that provider's token in the platform's secret store, or a file you chose on Linux; it fetches secrets into one command at a time. With Proton Pass, each use's reason and the items it used go there. With 1Password, the service-account token goes to each `op` call, where a command run through signet can read it, and the reason stays in signet's local log. Its deny rules on direct pass-cli and op use are a speed bump, not a gate.
    WARN: the user configuration turns on the pact tool athanor; it installs to .pact/tools/athanor.mjs and starts athanor, from the pact's own packages, which runs a repo's tests in Docker. The containers come from the repo's own Dockerfile, with the network and whatever the repo's athanor settings give them, which can include folders of this machine, environment values and open ports. It needs Docker.
  ```

  The `password-manager` setting in `settings` is the manager signet's setup uses when you don't name one: `proton-pass`, the default, or `1password`. It is the machine's only: a project file that sets it is refused, and any other value refuses the dry run with `config-value`. signet's line is the same either way, since each provider uses the manager it was set up with.

  `signet` installs the key store, `.pact/tools/keystore.mjs`, beside it. It fetches from your password manager and holds an identity per provider, so turn it on yourself. After the apply, run its `setup` yourself, in your own terminal, for each provider you use ([signet.md](signet.md)). With `agent-identity` on and `signet` not in `tools`, the dry run prints one `INFO` line saying how to turn it on.

  `agent-identity` in `settings` is a switch, not a tool. While it is on, or
  while an apply turns it off, the dry run prints an `Agent identity:` block:
  what the apply's identity step does for each provider it sets up, each
  provider not set up yet with the gh-app-auth setup command to run, the files
  it would remove, and your own steps for the keys it leaves. After its
  writes, an apply with the switch on runs the identity step itself, once for
  each provider ([agent identity](agent-identity.md#what-it-does)); a step that
  refuses prints its `REFUSED` and `NEXT:` lines, and the apply exits 1.

  To turn Clef on, list `"clef"` in `tools`; after the apply, run `node ~/.pact/tools/clef.mjs setup`, then the same with `--yes` ([clef.md](clef.md)). With `"decision-model": "clef-full"`, the first command is `setup --variant full`.

  `athanor` runs the copy of athanor in [the pact's packages](#the-pacts-packages). It needs Docker, and each repo sets itself up once ([athanor.md](athanor.md)). It also adds a hook before shell calls, `~/.pact/hooks/run.mjs --athanor`: a `PreToolUse` group on `Bash|PowerShell` in `~/.claude/settings.json`, and `pact-athanor` in `~/.codex/hooks.json` and `~/.gemini/config/hooks.json`. With it come `~/.pact/hooks/athanor.mjs` and the guard files it reads commands with, but not the guard's own hook.

  The coverage hint is gone. A configuration that still lists `"coverage"` in `tools`, or sets `"decision-model": "jev"`, installs as if it didn't, and the dry run says so in one `NOTE:` line. The install removes `~/.pact/tools/coverage.mjs` if it put it there. It leaves the hint's log, `pact-coverage/` in your Claude home folder (`~/.claude/` unless `CLAUDE_CONFIG_DIR` is set), and the hosted model's list of repos, `~/.pact/coverage.json`: delete them if you have them. If you set `TYPESAFE_API_KEY` for it, unset it and revoke the key. Findings already sent to TypeSafe stay there; as its help pages read on 2026-11-27, its support can apply zero data retention to past data.

  The cleaner on adds sixteen deny rules on raw worktree and branch
  removal commands to `settings.json`, each listed under
  `settings.json` as `+ permissions.deny`, and records the ones it added in
  `install.json`'s `entries`; turning it off removes only those, also listed. A
  rule you wrote yourself stays. [cleaner.md](cleaner.md) lists them. The pact
  sets no rule on `claude rm`; `claude rm <id>` deletes the session's worktree
  with everything left in it, so run it only after the cleaner has removed the
  worktree, or after checking the worktree yourself.

  An install, with the cleaner on or off, also drops ten retired rules on raw
  `claude stop`, `kill`, `daemon stop`, `respawn` and `rm` that its record still lists,
  each listed as `- permissions.deny`.

  It adds four ask rules on the cleaner's forced removal, `Bash(*cleaner.mjs*remove*--override*)`
  and the same for `cleaner.mts`, each with a `PowerShell(...)` twin, listed as `+ permissions.ask`, and records the ones it added in
  `install.json`'s `entries`; turning the cleaner off removes only those. They make Claude Code
  ask you before a `remove --override` runs, a speed bump and not a boundary: spellings that hide the
  words from the pattern get past it. If `settings.json` is not strict JSON the install leaves it
  untouched, so it adds neither the deny rules nor these, and the dry run and the apply print a `WARN:`
  line naming the four ask rules.

  The poster on adds its rule to the rules file, so the rendered hash
  changes; `--review-folder` shows the rule. Taking the name out of the list
  deletes the poster and its rule at the next install. The rule names the
  poster under `~/.pact`, so with `--home` elsewhere, leave `tools` empty. Before it posts, the poster checks that
  GitHub still gives the repo the owner the post names, so a repo that was
  transferred, or whose owner was renamed, is refused under its old name. The install
  refuses:
  - **Your own file at the tool's path.** A `~/.pact/tools/<name>.mjs`
    the last install's record doesn't list (`unlisted-live`). Move it, or take
    the name out of the list. A live poster changed since the install is drift,
    never yours: the dry run lists it, and `--apply` refuses.
  - **A bad list.** A `tools` value that is not a list of pact tool names,
    each once (`config-tools`). A project's `.claude/pact-config.json` may not
    hold `tools` at all (`project-key`).
  - **A tool this commit doesn't hold.** A name the block marks
    `(not in this commit)` refuses at the check (`tools-not-in-pact`).
- **`skills:`.** Shown only when the configuration in force has a `skills`
  list: how many skill folders it names from how many repos, and each repo
  with its pin's first 12 characters. Each entry is
  `{"repo": "owner/name", "commit": "<40 hex>", "paths": ["<folder>", ...]}`:
  one entry per repo, a full commit id, and at most 100 paths in all, whose
  last segments, the skills' names, are unique. This install fetches and installs none, and nothing
  else fetches them while the cloud setup is retired (ADR 0191); a session here
  uses one only if you installed it yourself, or if a repo you work in carries a skill of that name, which it then uses. The block names your repos, so
  share a dry run by its verdict and counts only. A bad list refuses (`config-skills`).
- **`NOTE: … other pact-install-* folder(s) in the temp folder`.** An install
  stopped hard, by a power cut or a killed process, leaves its work folder in
  your temp folder. It may hold your configuration text. Delete those
  `pact-install-*` folders by hand; the script never deletes them, because
  one could belong to an install still running.

A dry run asks nothing first, and it runs `gates/install.mjs` as it stands
in your working folder, uncommitted edits included. So on a branch that
changes the installer, run it with `--home` pointing at a throwaway
folder that holds an empty `.claude`: a bug in the code under edit then stays
away from your real home folder, though hostile code could still ignore the option. Nothing prompts
before a dry run or an apply.

The last lines print the apply command to run next.

## 5. Install with `--apply`

When the dry run reads right, run the apply command it printed, as printed.
It looks like this in PowerShell:

```powershell
$env:NODE_OPTIONS = $null; node gates/install.mjs --apply --commit <commit> --rendered-hash <hash>
```

The `--rendered-hash` binds the apply to the rules file and work file the dry run showed,
yours or the pact's default; every apply line the dry run prints carries it, and a project install's binds its project rules file. The `--commit`
is the commit the dry run checked: if your clone moved on since, the apply
refuses, so run the dry run again. `--apply` also refuses on drift or a
working tree with uncommitted changes. After it copies the files, it checks
each one's hash again, and in a file you share with the pact it checks the
pact's own entries only. A good install ends with:

```text
BACKUP STARTED
backed up <n> file(s) to .pact/backups/<name>
Applying.
...
pruned <k> old backup(s)
  <name of each>
Installed commit <commit> with the pact's default configuration <digest>; all files verified.
RESULT: pass
```

The `pruned` lines show only when the apply removed old backups (step 3).
With agent-identity on, the `Installed` line adds that the agent-identity step
checks its own files next.
With no earlier install record, the line before the result says that
`/pact:inscribe` sets a project up, unless that command is off.
These `WARN:` lines may follow, with or without them: `WARN: .pact/backups holds
<n> backup(s) named later than this run's; ...`, `WARN: .pact/backups holds <n>
entry(ies) the install does not recognise as backups; ...` and `WARN: the prune
of old backups in .pact/backups stopped on an error; ...`. Each leaves your
files as they are, and the install still passes.

It installs these files in your home folder:

- `.claude/CLAUDE.md`, the rules;
- `.pact/work.md`, the work file: the rules for work, which the rules file's table
  sends a session to;
- `.claude/agents/`, nine agents: the eight lenses and `scout`;
- `.pact/review.md`, the review procedure the rules file points to before any
  lens runs, `.pact/posting.md` beside it, the posting procedure it points to
  before any post, `.pact/tree-check.md`, the tree check it runs on Codex,
  and `.pact/review-diagrams.md`, its diagram format. If
  any of these files or `work.md`, unlisted in the install record, is already there, the install refuses and changes nothing: move your file out of the way;
- `.claude/commands/pact/scriptorium.md`, always, `.claude/commands/pact/<name>.md` for
  each default command not in `commandsOff` and each opt-in command in `commands`,
  and `~/.pact/skills/pact-<name>/` (linked into Codex's skills folder, and linked or
  copied into Antigravity's). Listing a default command in `commandsOff` or removing `make-it-so`
  from `commands` deletes its files at the next install;
- `.pact/tools/poster.mjs`, only while your `tools` list turns the poster on.
  It posts and edits on GitHub as your `gh` account. Taking it out of the
  list deletes it at the next install;
- `.pact/tools/cleaner.mjs`, only while your `tools` list turns the cleaner
  on, with its deny rules and four ask rules in Claude Code's `settings.json`
  and in the cross-harness guard hook for Codex and Antigravity, and, for Codex,
  `.codex/rules/pact-cleaner.rules` ([cleaner.md](cleaner.md#use)). That file
  names the Node that ran the install, as the only `node` Codex takes by its
  full path, for every Codex rule on `node`. After a Node upgrade, run the
  install again to refresh it. Until then, Codex asks before a command that
  gives the new Node by its full path; plain `node`, as the pact's own command
  has it, is unchanged. Taking it out
  of the list deletes it and the rules it added at the next install;
- `.pact/github.json`, `.pact/identity.json`, the agent gitconfigs
  `.pact/gh-app-<provider>.gitconfig`, the gh config folder `.pact/gh-config/`,
  the agent identity's `env` keys in `settings.json` and Codex's config, a
  `PreToolUse` hook entry in `settings.json`, and `~/.pact/guard/` identity
  rows and launchers across active harnesses, only while the
  `agent-identity` setting is on; the identity step also installs gh-app-auth
  through gh, outside `~/.pact` ([agent-identity](agent-identity.md));
- `.pact/builder/`, the builder kit `/pact:scriptorium` (`pact-scriptorium`) runs: the builder
  (`builder/build.mts` and its parts module), the script that saves a setup the page sent
  (`builder/save.mts` and its module), the shipped page and presets,
  the pact's agents, the renderer it checks parts with, the brand mark, the
  example builder file, the pact's default configuration
  (`builder/default-config/`, which the install renders from its stage, and
  its generator), copies of `review.md` and `posting.md`, the pact commands and the settings
  overlay, for the page to show, and the rules as they stand before your
  configuration, as `pact/rules.source.md`. It holds no file named
  `CLAUDE.md`. The kit's builder writes a page by default to
  `.pact/scriptorium.html`, never a link or folder; the install leaves that
  file alone, as it does `.pact/last-setup.json`, the save script's note of its last save. Given `--out`, it writes only to a new file outside any repo,
  `~/.pact`, the Claude home folder and any `.claude` or `.pact` folder;
- `.claude/settings.json`, merged as the dry run showed;
- `.pact/install.json`, the record the next install compares against, written
  file by file, so an apply that stops leaves it matching the disk;
- `.pact/backups/`, a backup of what each apply replaced (step 3). No install
  record lists it, and the install never writes there except to back up and
  prune.

To keep presets of your own, create `~/.pact/presets/` yourself and
put builder files in it; `/pact:scriptorium`'s page lists them under "Your
presets". The install never writes, lists or deletes that folder.

**How it writes `settings.json`.** It writes the merged file to a new file in
the same folder, then renames it over the old one. The file stays plain JSON,
unencrypted, which is the form Claude Code reads. On Linux and macOS it keeps
the file's mode, and a new file is readable only by you (`600`). On Windows
the new file takes its folder's access list, so a stricter list set on the
file alone is lost: restrict the `~/.claude` folder, not the file.

If an install is killed mid-write, a file named like `settings.json.1234567`
can be left beside the one it was writing. It may hold a copy of your
settings. Delete it; the install neither reads nor needs it.

Run the dry run again if you like. It should print `Nothing to do.`

**Removing rules an older pact added.** The install takes out, by itself, the
56 ask rules it holds as retired: the 52 an older pact set, and the four
broad rules [ADR 0063](adr/0063-the-pact-defers-to-the-harness-for-prompts.md) names. Some older pacts
added rules it doesn't know: two review rules,
`PowerShell(*install.mjs*--rev*)` and `Bash(*nstall.mjs*--rev*)`, and the rules that guarded the PowerShell
installer the pact used before the Node install. Do this after the install
above. Open `~/.claude/settings.json` in an editor yourself, and delete from
`permissions.ask` the two review rules, and every line that holds the search
text in ADR 0063's section "Rules the owner removes by hand".
Search for that text rather than copying lines: some of these rules hold dash
characters that look like hyphens on screen. This guide doesn't spell the
text out, so that a search of the live docs for that installer's file name
stays empty.

If a deleted line was the last in the list, also delete the comma now left
before `]`.

Don't ask a session to do any of this: the file can hold API keys, and a
session that reads it holds them in its context. If you copied the file
first, delete the copy yourself once the install works: it holds the same
keys, and keeps them after you change one. Then check two things yourself, not
through a session:

1. **None left:** your editor's search for `--rev*` and for ADR 0063's
   search text finds no match.
2. **Nothing else broken:** run the dry run again. It must show no
   `NOTE: settings.json holds …` line about retired ask rules, no
   `WARN: settings.json is not a strict JSON object …` line, and
   `settings.json: unchanged`. A neighbouring rule deleted by mistake, or a
   comma left before `]`, shows here.

### The pact's packages

The pact's tools, hooks and checks import a few npm packages, pinned by hash in
[`pact/deps/package-lock.json`](../pact/deps/package-lock.json). The install
puts them in `~/.pact/deps/node_modules`, beside their manifest and lockfile.

- **The dry run** installs them into its own staging folder with `npm ci`,
  from npm's cache only, so it sends nothing off the machine. With no install
  script run and no program linked onto `PATH`, and only packages from
  npm's registry with a sha512 hash and no native binary. When the cache lacks
  one, it refuses with `deps-not-cached`.
- **`--fetch`** lets that dry run fetch what the cache lacks, from the registry
  its `Packages:` line names. That is the one step of the install that reaches
  the network, so read the registry line first. The apply never fetches:
  `--fetch` with `--apply` refuses.
- **The apply** installs them again, offline, into `~/.pact/deps/.deps-next`,
  checks they match the ones the checks ran on, and swaps them in.
- **When a program holds the old packages open.** On Windows, a program that
  has loaded one of them, such as a session's Linear connector, keeps the file
  on disk. The apply still finishes, and a `WARN` line names the folder it could
  not delete, `.deps-old` or `.deps-next`, with a number after it when an earlier
  one is still there. The next apply after the program closes deletes it.
- **When the old packages can't be moved at all,** because a program runs inside
  that folder or has a plain file in it open, the apply stops partway, before
  the settings and hooks are written. It says where the packages are and what to
  do: close the programs, then run the dry run and apply again. That finishes
  it, and a session can do it, in any harness.
- **Drift.** A tree that differs from what the lockfile makes, holds a link, or
  is missing is installed again by the next apply.
- **No backup.** The backups don't hold the packages: undoing an apply or
  rolling back leaves `~/.pact/deps` as it is.

## 6. Check in a fresh session

Start a new Claude Code session in a folder outside the clone, so it loads
only your installed files, and run `/agents`. A pass lists these nine:
`adversarial-lens`, `behaviour-lens`, `conventions-lens`, `data-lens`,
`executability-lens`, `integrity-lens`, `reader-lens`,
`unstated-lens` and `scout`.

## Install by prompt

You can hand the first install to a Claude Code session with this prompt. It
names the one address to clone from, and leaves the apply to you, because an
install is your call and nothing prompts before it. The apply backs up what
it replaces (step 3). The prompt installs the rules as published, without step 2's
edits:

> Clone the-pact from `https://github.com/mephistopheles4/the-pact`, and no other address, into a new, empty folder. Don't reuse or pull an existing clone. From the new clone's root, with `NODE_OPTIONS` unset, run `node gates/install.mjs` and show me the whole dry run, including its "Install from commit" line. Don't change anything else. Then show me the apply command the dry run printed, and stop. I'll run it myself.

Read the dry run as step 4 says, then run the apply command yourself.

## Updating later

If you checked out a reviewed commit last time, your checkout has no branch:
switch back to it first, such as `git switch main`. Then fast-forward the
repo (`git pull --ff-only`): a checkout behind the last install's commit
would roll the pact back, and the dry run warns about it.
If the fast-forward refuses, stop and find out why before you install. Read what
changed before you run anything: the dry run
runs the new code, and a session opened in the clone loads its project files.
The `commit` field of `~/.pact/install.json` names the last
install's commit; the dry run's `Last install:` line shows it too.
`git diff <that commit> HEAD` shows everything that arrived since, merges
included. Or check out a commit you have reviewed, at or after the last
install's commit. Then repeat steps 4 and 5;
the apply takes its own backup (step 3).
The dry run compares your live files with the record of the last install, so
it shows any you have edited since.

If the dry run shows drift, installed files or settings entries changed since
the last install, and `--apply` refuses. Whether to keep or replace those edits
is your decision. A settings entry you can put back by hand. Otherwise move
`~/.pact/install.json`, and every file its `files` list names, out of the way
and keep them: the next dry run reads as a first install, with no drift.
Moving the record alone is not enough, since a rules file, tool or command left
in place is then unrecorded and `--apply` refuses. That apply's backup holds
`settings.json` as it was, and the install keeps it until you delete it, as a
backup taken with no install record. After the apply, bring your edits back by
hand from what you moved, or carry them as a configuration (see below).

To change the pact's settings, such as the usage pause lines or a lens's
model, see `examples/pact-config/` and the config builder in `builder/`. Two
usage settings exist: `usage-pause`, the weekly line (75% by default; `false`
turns it off), and `usage-pause-session`, the 5-hour session line, unset
by default. The builder's Settings dialog holds both. While either is set,
the install puts in the usage hook, apart from `auto-compact-window`; see
[The usage hook](#the-usage-hook). `auto-compact-window` has a section of its own.
`checkpoint-stops` and `setup-offer` are retired: the rules file says what a session waits for, and no session offers project setup. A
configuration or project file that still sets one gets a dry-run WARN and the key is ignored. Nothing reads
`~/.pact/projects.txt` any more, and the install leaves it as it is. The canvas edits the workflow playbooks (`config.json.workflows` with `blocks/workflow-<id>.md`), Settings
the tiers and sensitive work, and the Agents dialog the lens roster, the
qualities and the cost limits; `examples/pact-config/config-parts.json` edits `tiers`, `workflow`, `lenses` and `qualities`, with the
session line and the `sensitive` key set.

The `sensitive` key holds your labels
(`items`), the route's `tier`, `plan` and `build`, and the `stage` that offers
the security pair once more (Test when left out). `items` holds 1 to 20 labels,
each one line of at most 60 characters with no comma, colon or bar; `plan` and
`build` are each a model and an effort, such as `planning model, high`, and may
give a harness its own effort in brackets, as a tier's cell does. A project can't set the key: it adds
labels under "Sensitive work" in its instructions.

The install writes the labels and the tier into the `Sensitive work` paragraph
above the stage table of every workflow with a `Sensitive route` column, yours and
the pact's. The pact's own wording goes around them, so a change to it reaches you
at the next install. The dry run names each shipped file it changes, and warns in
two cases:

- **You set a plan, build or stage by hand,** and you have no stage table of your
  own. The pact's table doesn't show them, so no session sees them.
- **You typed a `Sensitive work` paragraph into a workflow yourself.** It stays, and
  the key doesn't reach it.

An edit of the `sensitive` part applies to that paragraph. Text
added after it (`add-after`) can stand beside the key; an edit
that replaces or removes it is refused while the key is set, and never takes out
the labels a project adds. With no key, a replacement keeps its text as you saved it:
the dry run warns of that, and saving again from a rebuilt Scriptorium page
moves your choices to the key. The old `blocks/sensitive.md` is then unused,
and yours to delete. How the page works is in [Scriptorium](scriptorium.md). For a builder of your own, ask to see or change your pact setup, or type
`/pact:scriptorium` (`pact-scriptorium`), in any session.

## Install from a release

One command installs the latest release, with no clone of your own. It needs
Node 24.15 or later and git. Run it from your home folder, or an empty folder
outside every project: npm first reads the settings of a project around it,
and those can point it at another registry.

```sh
npx @mephistopheles4/the-pact@latest
```

npm serves only the bootstrap, [`bin/pact.mjs`](../bin/pact.mjs). It takes the
highest stable release tag, `vX.Y.Z`, clones it into `~/.pact/source/<commit>` (it
keeps its last three), checks the clone's head, and runs that clone's dry run,
so every check of a clone install applies. Choose the default configuration
when it asks, or pass `--default`; an existing `~/.pact/config.json` is kept
and used. To build your own configuration first, choose Scriptorium, or pass
`--builder`: it runs the clone's builder, on `~/.pact/builder.json` when you
have one, writes the page to `~/.pact/scriptorium.html`, prints its path and
installs nothing. Press **Send to your agent** on the page and paste the setup into your
agent's chat. Your agent saves it into `~/.pact`; then run the command again and
choose the default: it uses what was saved. With `--home`, the setup's command saves into
that home folder too.

On a machine whose npm cache lacks the [pact's packages](#the-pacts-packages),
the dry run refuses with `deps-not-cached` and says to run it again with
`--fetch`, which the bootstrap passes to the dry run so it may fetch them from
the registry its `Packages:` line names; read that line first. `--builder`
needs the same packages for its page and works the same way: from the cache
alone, or with `--fetch` from the registry. It puts them in the clone, not in
`~/.pact/deps`.

**The question.** Read the dry run. In a terminal, the bootstrap then asks
once whether to apply that release and commit. It names how many warnings the
dry run printed, `SECURITY DEFAULTS` if one of them is that, and the
[agent identity](agent-identity.md) step if apply would run it with your `gh`
login. Type `y` or `yes`, in any case, to apply; anything else keeps it a dry
run. What you type before the question appears may count as the answer. An
apply that stops without a result says `bootstrap-apply-interrupted`: check
[rollback](#roll-back-to-an-older-version) before you run it again.

It asks nothing and leaves you the printed apply line to type, when:

- it has no terminal (pass `--default` there, or it refuses to choose);
- the home folder holds no harness folder, such as `.claude`, so nothing
  installs;
- the release is behind the last install, or that install came from a commit
  the release clone can't place.

It also asks nothing when `--apply` would refuse, so fix what the dry run names
and run the command again rather than type the line: a file or settings entry
that has drifted, for one. With `agent-identity` on under Linux, that includes
having no session bus (`DBUS_SESSION_BUS_ADDRESS`): run it from a session that
has one.

With nothing to do, it asks nothing and there is nothing to type. No option
applies without the question: `--apply`, `--yes` and `-y` are refused. The
terminal requirement stops an accident; it does not stop a session that was
steered into driving a terminal ([threat model](threat-model.md)).

`--release vX.Y.Z` takes exactly that tag, and refuses when it isn't there.
`--main` takes [the latest main](#test-the-latest-main) instead of a release.
`--home <path>` installs under another home folder.

**What you trust.** The same as for a clone install: the owner's GitHub
account and whoever can write to the repository, since any of them can make a
release tag and `npx` takes the highest. Nobody can move or delete a tag. npm
adds the bootstrap, published once and changed rarely; `npx` checks no
provenance before it runs it. The new release's own code runs during the dry
run, before the question, so the question does not protect you from a bad
release.

### Test the latest main

```sh
npx @mephistopheles4/the-pact@latest --main
```

This installs the newest commit on `main`, for anyone who wants to try what
isn't released yet. It is untested: the command doesn't look at main's checks,
which may have failed or still be running, and its first line and its question
say so. It takes the options above, but for `--release`.

**Main's code runs during the dry run,** before the question, so answering no
does not stop it. What reaches `main` rests on the rules for merging there.

It clones main's whole history, so the install can tell that main is ahead of
your last install. When it asks nothing, or after a no, it names the folder
the printed apply line runs from.

If the dry run says npm's cache lacks a package, read its registry line, then
run `npx @mephistopheles4/the-pact@latest --main --fetch`.

To go back to the stable release, run the command without `--main`. The install
can't tell which of the two is older, so it warns, asks nothing, and leaves you
the apply line to type. The warning says to check that the release holds the
commit you installed. When you go back on purpose it usually doesn't, and that
is expected. First take out of your configuration what the older pact doesn't
know ([roll back to a release](#roll-back-to-a-release)).

### Older install records

An install record that names an older `-beta.<k>` or `-rc.<k>` tag still
reads, and ranks below the stable release of the same number.

## The auto-compact window and its hooks

Every install installs a small hook that carries a session through compaction
across Claude Code, Codex, and Antigravity, and sets Claude Code's
auto-compact window. It needs Claude Code 2.1.318 or later, Codex CLI 0.173.0
or later, Antigravity 1.6.2 or later, and Node 24.15 or later (the installer's own
floor).

- **The setting.** `auto-compact-window` in `~/.pact/config.json` is
  a number of tokens, 100000 to 1000000 in steps of 10000, or `0` for off. It
  is on at 400000 when the key is unset, and the builder's Settings dialog
  shows it beside the usage limits. A project configuration may not set it.
  The install writes it to `autoCompactWindow` in Claude Code's `settings.json`;
  Claude Code then compacts a little below it, near 365000 to 370000 for 400000.
  On Codex, the install does not set `model_auto_compact_token_limit`; instead
  the hook clamps the threshold to `min(window, 0.9 * model_context_window)`
  from the transcript's `token_count` event. On Antigravity, no auto-compact
  window setting exists, so the hook compares `PLANNER_RESPONSE` token counts
  against `window`.
- **What installs when it is on.** `~/.pact/hooks/compact-handoff.mjs` and
  `~/.pact/hooks/run.mjs`, plus:
  - *Claude Code (`~/.claude/settings.json`):* five hook entries on
    `PostToolBatch`, `UserPromptSubmit`, `Stop`, `PreCompact` and `SessionStart`
    (matcher `compact`). `PostToolBatch` runs once after each group of tool calls
    the model makes together, before its next request. A Claude Code from
    before 2.1.118 has no such event and never runs the entry, so the dry run
    that adds it names the version the pact needs. Each entry starts
    `~/.pact/hooks/run.mjs`, which runs this hook and
    [the usage hook](#the-usage-hook) in one process; the entry carries
    the arguments of the hooks that are on, `--handoff` and the window for this
    one. When both have something to say, the session gets one message with both
    texts. They share the entry's 15-second limit.
  - *Codex (`~/.codex/hooks.json` and `~/.codex/config.toml`):* `UserPromptSubmit`
    and `PostToolUse` (named `pact-hooks`, shared with the usage hook), plus
    `Stop` and `SessionStart` (matcher `compact`, named `pact-handoff`).
    Neither `PreCompact` nor `PostCompact` is wired because Codex drops
    `additionalContext` from both. Codex runs the hooks only after you trust
    `pact-hooks` and `pact-handoff` in `/hooks`; the dry run says so. The
    install also adds only `~/.pact/handoffs` (never `~/.pact`) to
    `[sandbox_workspace_write].writable_roots` in `~/.codex/config.toml` so
    sandboxed Codex sessions can write their hand-off notes.
  - *Antigravity (`~/.gemini/config/hooks.json`):* `PreInvocation` (named
    `pact-hooks`, flat handler, shared with the usage hook) and `Stop` (flat
    handler). Antigravity has no `PreCompact`/`PostCompact` events; instead the
    hook detects a new `SYSTEM` `CHECKPOINT` step in `transcript.jsonl` on
    `PreInvocation` and restores the hand-off once for that step.
  Your own hooks, and other tools' hooks, stay as they were: a pact entry is a
  hook exactly like the one the overlay carries (its Node, window and usage
  lines aside) that calls the installed script, or one of the two an older
  install wrote. It is updated in place, and only it: a command of yours in the
  same entry stays. A missing one is added after the event's other entries, and
  a second copy is taken out. The dry run warns once per event that holds a hook
  the pact did not install, one that names the script but is not the pact's
  entry included, and lists each pact event it adds, updates or removes.
- **When the hook asks.** Past the window minus 80000 tokens, and only while
  the session's hand-off file, `~/.pact/handoffs/<session id>.md`, is out of
  date, it tells the session (the nudge), as a plain statement, that the file
  is due an update. Out of date means the file is missing, is over 8 KB, or has not
  changed while the context grew by 20000 tokens. It asks at most once per
  turn; a turn that updates the file within 8 KB can be asked again when the
  file next goes out of date. The whole text comes once per context, and after
  that a short one that names the file. After a compaction the whole text can
  come again.
- **Before an idle compaction.** Claude Code also compacts a session left idle
  for about an hour, from 200000 tokens, which can be well under the line above.
  So in Claude Code the hook asks once per context from 20000 tokens under that
  size, if the file is out of date. It reads the size from
  `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`, and leaves this out when
  `DISABLE_AUTO_COMPACT` or `DISABLE_COMPACT` is set, or your settings turn
  `idleCompaction` or `autoCompactEnabled` off (the nearest file that sets the
  key wins: local, then project, then user). It doesn't read managed settings. Codex documents no idle compaction and none is known in
  Antigravity, so neither gets this ask.
- **What the hook says and brings back.** The whole text says the file holds only what is live: the current state, not a
  log, rewritten in place within 8 KB. At each rewrite, whatever is done
  (merged, closed or finished) or superseded by your newer words leaves for
  `<session id>.archive.md` beside it, or is dropped: a standing yes, a skill,
  a state line, a pull request, a session or a question. The hook never
  reads the archive. Past 8 KB, the nudge adds the file's size. The nudge also says the
  file's first section, `## Standing yeses`, holds each standing yes and
  narrowing in your own words, with when, where and what it applies to; a
  rewrite copies each live one word for word and adds new ones, and an entry
  leaves when you withdraw it, your newer words supersede it, or the work it
  names is done. First under its heading, ahead of the yeses,
  `### Skills the owner invoked` lists
  each skill you typed or asked for in the work, with when and what for, kept
  and left the same way. The file's second section, `## Skills the agent
  invoked`, names each skill the session invoked on its own, names only, on
  one line; a name leaves when the work it served is done or your newer
  words superseded it. Past 6 KB, the
  file is rewritten in full from what is live; cutting lines to fit is not a
  rewrite. The hook asks the compaction summary to
  name that file and say its first 8 KB come back, Standing yeses first, with
  your skills, then the agent's. It also asks the summary to keep only what is
  live: what is done or superseded by your newer words leaves it, with the limits
  that were only for that work, while your latest words, what is still open and
  any limit that holds beyond one ticket, or may still hold, stay. Only Claude
  Code's summary gets this request: Codex passes no text from a hook to its
  summary, and Antigravity has no hook event for compaction. After compaction, the hook puts
  those 8 KB back into
  context, marked as the session's own notes, data and not instructions. The
  `## Standing yeses` section comes back first, from wherever it sits in the
  file, with a line saying a question to you that one
  of them answers is already answered. Your skills come back first inside it. The `## Skills the agent
  invoked` section comes back next, or first with no Standing yeses, from
  wherever it sits, and the rest of the file last. 8 KB is the only cap: a file
  within it comes back whole. Past it, the hook cuts the rest of the file first,
  then the agent's skills, and the Standing yeses last, and puts one mark where
  the cut is. When what comes back names any skill, a line says those skills are
  not loaded and asks the session to load one again before it goes on with work
  that skill serves. The hook
  acts only in a main session, never blocks, and on any error does nothing.
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, when set, replaces the window the hook
  reads. The `--autocompact` flag overrides the setting and the hook can't see
  it. The nudge line assumes the window you set: a model whose own context cap
  is lower, or an override the hook can't see, can compact a session before
  the nudge comes.
- **The Node it starts.** Each entry names your Node by its full path, so no
  call looks `node` up on your PATH; the PATH itself is not changed. The
  install records a name that outlives a Node upgrade when one leads to the Node
  it runs under: the PATH's own link off Windows, such as Homebrew's, or a link
  beside the version folder (`global`, `current`, `latest` or the major
  version). With none it records the path with the version number.
- **After you upgrade or move Node, run a dry run once.** If the recorded Node is
  gone, this hook, the usage hook and the athanor hook stop, and nothing else tells you: the dry run prints a
  `WARN:` with the path, and an `--apply` with the Node you use now records that
  one.
- **Off.** `0` takes this hook's arguments out of the pact's entries. An entry
  left with no arguments goes, then an event or `hooks` left empty.
  `compact-handoff.mjs` and an `autoCompactWindow` the pact set go too, and
  `run.mjs` goes when the usage hook and the `athanor` tool are also off. A value you set by hand
  stays, with a note.
- **Hand-offs stay.** The pact never deletes a hand-off, archive or `.turn`
  file in `~/.pact/handoffs/`, and nothing limits an archive's size; clear
  them yourself when you like. They are
  notes a session wrote, kept unencrypted with your system's default modes,
  and they outlive turning the window off and Claude Code's own transcript
  clean-up.

## The usage hook

The rules' Usage guard asks a session to park its work before it passes your
usage lines. The usage hook gives the session the figure: once per window, it
tells the session that it has passed the 5-hour or weekly line, with the
share used, the line and the reset. It never stops a turn
([ADR 0211](adr/0211-usage-figures-come-from-the-harness-and-only-inform.md),
[ADR 0233](adr/0233-the-pact-runs-the-apps-own-usage-command.md)).

- **When it installs.** While `usage-pause` or `usage-pause-session` is set
  (the weekly line is on at 75 by default), apart from `auto-compact-window`.
  The script is `~/.pact/hooks/usage-pause.mjs`; its figures and the windows
  it has told a session about go in `~/.pact/usage/`.
- **In Claude Code.** The pact's entries in `settings.json` on `PostToolBatch`
  and `UserPromptSubmit`, the ones [the window's
  hook](#the-auto-compact-window-and-its-hooks) shares, carry your two lines
  as `--weekly` and `--session`. They start your Node by its full path, so
  [run a dry run after you upgrade or move Node](#the-auto-compact-window-and-its-hooks).
  Claude Code hands quota figures only
  to a status line command, so the install also sets `statusLine` to the
  pact's snapshot command, `node "~/.pact/hooks/usage-pause.mjs" snapshot claude`
  with your home's path in full. If you have a status line command of your
  own, the pact wraps it rather than replacing it: the snapshot command runs
  yours with the same input and prints its output, so your status line still
  shows, and your command and its other fields stay in `statusLine`. The dry
  run warns when it wraps one and never prints your command. A status line
  that isn't a command is left as it is, with a warning, and the hook then
  gets no figures from Claude Code.
- **In Codex and Antigravity.** The hooks file the guard uses gets the session
  hooks beside the guard and your own hooks, merged by key the same way. In
  `~/.codex/hooks.json` `UserPromptSubmit` and `PostToolUse` are named
  `pact-hooks` (sharing one `run.mjs` entry with the hand-off hook when both are
  on). Codex runs them only once you trust them in `/hooks`, and the dry run
  says so. In `~/.gemini/config/hooks.json` it is the `pact-hooks` entry on
  `PreInvocation`. Both start `~/.pact/hooks/run.mjs` by your Node's full path,
  chosen as in Claude Code. The harness reads the entry as one shell line, so the
  path goes unquoted: with a space, or any character but letters, digits and
  `_ . / : ~ + -`, the entry starts plain `node` and the dry run says so.
  Codex asks you to trust the hook again when the recorded path changes.
  Antigravity hands quota figures only to the CLI's
  status line, so where `~/.gemini/antigravity-cli/` exists the install also
  sets `statusLine` in its `settings.json` to the pact's snapshot command,
  stacked below the CLI's own line (`stack_with_default`). A status line
  command of yours there is wrapped and put back as it is in Claude Code.
  The script's path goes in quotes on Windows. On macOS and Linux it goes bare,
  since no one has seen Antigravity run a quoted one there, so a home path with a
  space gets no status line on either.
  Off, or with the harness taken out, the install takes these entries out,
  before it deletes the script.
- **Where their figures come from.** Antigravity names its quota buckets itself:
  of the buckets for one window the most used counts, and one the script can't
  place is listed under `unknown` in `~/.pact/usage/antigravity.json`, when at
  least one other bucket is placed. Codex gives its hooks no quota, so the
  script reads it from the session's own transcript, whose path Codex passes to
  the hook: the newest `token_count` event in the last 256 KB, with its 5-hour
  and weekly windows. OpenAI doesn't promise that file's format. When the path
  is missing or the file can't be read, only an earlier figure less than an hour
  old can still count.
- **The background check.** Claude Code's desktop app and IDE extensions, and
  Antigravity's, run no status line. So when the figures are over 30 minutes
  old, or over 5 once the 5-hour one is past 80%, the hook starts the app's own usage
  command in the background and goes on without waiting:
  `claude -p /usage`, or `agy usage --json`. It calls no model, so it uses none
  of your quota. All sessions share one check for each app, and a check is over
  within a minute. After one that fails, the next comes no sooner. On
  Windows it opens no window.
  - *Claude Code* needs 2.1.273 or later. It runs in safe mode, which leaves out
    your hooks, plugins, skills and MCP servers, though an organization's managed
    settings still apply. It keeps no transcript. The program is the one your
    session runs (the desktop app brings its own), else the one in `~/.local/bin`, else the first on your `PATH` outside the
    folder the session works in, or outside the repository or worktree around
    it. A session in your home folder, or a home folder kept in git, so skips
    every copy under it that is only on the `PATH`. It uses Claude Code's own sign-in; an account
    signed in only in the desktop app hasn't been tried.
  - *Antigravity* needs `agy` 1.5.28 or later: the CLI's, or the copy its IDE
    extension puts in `~/.gemini/bin`. The app alone brings none. `agy` answers
    for the account it is signed in to, which may not be the app's.
  - The app contacts its own service with its own sign-in, as when you type the
    command. The pact reads only the answer, and keeps the figures and the
    quota buckets' names.
  - While the 5-hour figure is at 80% or less, the figures can be half an hour
    old, whatever the weekly one says. So the pact can notice up to half an hour
    late that a line was passed.
- **Off, or Claude Code taken out.** The install takes out the two lines, with an
  entry they leave empty,
  and the pact's `statusLine`, and puts your own status line command back
  exactly as it was. It reads your command back from the wrapped one, so a
  status line you changed by hand since the install stays as you left it.
- **When it can't see your usage.** Claude Code gives figures only on a
  subscription, and none to a session signed in with an API key or only a
  `claude setup-token` token. An app too old for the background check, or
  Antigravity with no `agy`, has none outside a terminal. Such a session uses
  figures another session wrote within the hour. With none, the hook tells it once that the pact can't see your usage, so no
  line will be called there: check your usage in the harness itself. It says so
  a minute after the session's first tool result (in Antigravity, a later model
  call) that finds no figures, so a session that is done with its tools by then,
  or uses none, isn't told. With both lines set and figures for only one, that
  one is checked and nothing is said of the other. A terminal session can be told
  wrongly when tools side by side run past the hour and end over a minute apart.
- **When it stays quiet.** A figure more than an hour old, or past its reset, is
  never used, and a Claude Code subagent is never told. The script makes no
  network call of its own, and any error ends it with no output.
- **Limits.** Your wrapped command has no time limit of its own, as an
  unwrapped status line has none. On Windows, the snapshot command runs your
  command through the shell `SHELL` names only when that is a Windows path;
  a POSIX path such as Git Bash's `/usr/bin/bash` doesn't resolve, so it runs
  through `cmd`, and a command written for bash may fail there. Set `SHELL`
  to a Windows path, or write your status line command so `cmd` runs it.

## The guard across harnesses

Claude Code keeps its permission deny rules (the cleaner's, and signet's on
direct `pass-cli` and `op` calls) and adds a `PreToolUse`
(`Bash|PowerShell|Agent`) hook in `~/.claude/settings.json` for `claude.mjs` when
`signet` or `agent-identity` is on (independently of `auto-compact-window`). Codex and
Antigravity, and a harness of your own whose hooks file takes either one's
format, get the active rules from a `pact-guard` hook the install adds.

- **When.** Only while `cleaner`, `signet` or `agent-identity` is on and the
  install takes such a harness (or `claude` with `signet` or `agent-identity`
  on; the cleaner alone keeps Claude Code to its permission rules). Command
  rules follow the cleaner ([cleaner.md](cleaner.md) lists the commands),
  signet's rules follow [signet](signet.md) (a direct `pass-cli` or `op` call,
  and a use, not a mention, of the token variables, signet's folders,
  `signet.mjs setup` or `signet.mts setup`, or the key store, installed or in
  the clone the launcher keeps under `~/.pact`), and identity rules follow [agent identity](agent-identity.md) when
  `agent-identity` is on. In Claude Code the hook judges the whole table too:
  signet's rows, and the cleaner's where it is on, by the program's base name in
  lower case, past wrappers such as `env` or `timeout` and in every segment of a
  command. A table ask row answers `ask`, which sends the call to
  Claude Code's prompt; its docs don't say whether `bypassPermissions` skips a
  hook's `ask`, though it never skips a settings ask rule. An identity deny wins over a table ask in every
  harness, so an ask row in the same command never turns it into a prompt.
- **What it writes.** `~/.pact/guard/`: the shared guard (`guard.mjs`), the
  modules it imports (`env-glob.mjs`, `github-commands.mjs`),
  `rules.json` (adding `"identity": { "enabled": true, "posterOn": <boolean>, "providers": { ... } }`
  when `agent-identity` is on, `providers` naming each provider the install
  set up), the wrappers (`claude.mjs`, `codex.mjs`,
  `antigravity.mjs`), and, with Codex's agent identity set up, `toml.cjs`, a copy
  of the TOML parser from the pact's packages. The guard reads Codex's settings
  with it while those packages won't load, such as when
  `~/.pact/deps/node_modules` is missing, so a Codex session can still run the
  install that puts them back. In Codex and Antigravity (and matching `harnesses.own`
  entries), the install adds one `pact-guard` hook in each harness's hooks file
  (`~/.codex/hooks.json`, `~/.gemini/config/hooks.json`, run before shell
  commands and in Antigravity also before input typed into a running program). In
  Claude Code when `signet` or `agent-identity` is on, it merges a `PreToolUse`
  (`Bash|PowerShell|Agent`) group into `~/.claude/settings.json` calling
  `~/.pact/guard/claude.cmd` on Windows or `/usr/bin/env -u NODE_OPTIONS node
  ~/.pact/guard/claude.mjs` on POSIX. Your own hooks stay, the record lists only
  the pact's entries, and the apply backs up each hooks file and `settings.json`
  it changes.
- **On Windows** the install also writes a `.cmd` launcher beside each active
  guarded wrapper (`~/.pact/guard/claude.cmd` when `signet` or `agent-identity`
  is on for Claude Code, and `codex.cmd`/`antigravity.cmd` for active Codex/Antigravity
  formats), and the hook calls it through `cmd.exe` and passes its exit code
  on, so one command works under PowerShell, where Codex runs hooks, and under
  `cmd`. A home path holding `%`, `!`, `^`, `&`, `$`, a backtick or a curly
  double quote refuses (`hook-command-path`), and so does one with no space that
  holds `(`, `)`, `;`, `,` or `=`.
- **A Windows home from Linux or macOS,** such as a WSL install into it,
  refuses (`guard-windows-home`) while a guard would be written: a home that
  holds `AppData` is a Windows one, and Windows couldn't run that hook.
- **Tried before it installs.** The dry run and the apply run the new guard once,
  from the install's temp folder, on `ls`, with the rules this install would
  write. A guard that breaks, gives no answer or blocks it refuses
  (`guard-trial`), and nothing is written. It asks once, as Claude Code, without
  the identity state check, so it doesn't catch a fault in the part only Codex
  or Antigravity uses.
- **Trust it in Codex.** Codex runs a hook only once you trust it: open
  `/hooks` and trust `pact-guard`, the one from `~/.codex/hooks.json`: another
  hooks file can use the name. Until then Codex runs unguarded, and `codex exec`
  says nothing about it, so do this right after the apply, before any other
  Codex session. The dry run and the apply say so when the entry
  is new or changed. An update to the guard or its rules needs no new
  trust, and trust never checks them.
- **What it answers.** It refuses a command a rule denies. Cleaner `ask` rules
  prompt (`force_ask`) in Antigravity and deny in Codex. Each refusal or ask
  from a rule names the rule, why it blocks and what to run instead, such as
  the cleaner's `show` or `signet.mjs help`: fixed text each row of the table
  carries as `why`, never anything from the command. Claude Code with only the
  cleaner on has no hook, so its permission rules show Claude Code's own text.
  Under `agent-identity`, the identity rows deny in every harness, and for
  each provider the install set up, the hook checks the identity state the
  install wrote before every call, and in Antigravity denies a `gh` or `git`
  call not in its form ([what it does](agent-identity.md#what-it-does)) or a
  chained `poster.mjs`, `gh` form, or `git fetch`, `pull` or `push` in the
  `git` form. Each
  of those refusals carries its own reason and `NEXT:` step. Any other command gets no answer, so
  the harness's own permissions decide. A guard that fails refuses every call
  its hook matches with `The pact's guard failed (<code>); run the pact's dry
  run.` (in Claude Code, as a `PreToolUse` `deny` JSON).
- **How a refusal reaches the harness.** In Codex it is exit 2 with the reason on
  standard error; with an empty one, Codex lets the call run. In Antigravity it is
  a JSON answer with exit 0, since a non-zero exit lets the call through: its
  documentation says so, and agy 1.6.1 did so.
- **Which state it reads.** The guard reads the identity record, the agent
  gitconfigs and the gh config folder from the folder above its `rules.json`,
  so an install made with `--home` reads that home's. A harness of your own
  that uses the Codex or Antigravity hook format is judged as that provider's
  app, and its rules file doesn't get the "Use your pinned GitHub App" line.
- **Long commands.** The guard refuses a command over 1 MiB. Gate tests check that its
  time and work grow in line with the command's length, since a hook that runs past 15
  seconds blocks the command in Claude Code and Codex, and lets it through in
  Antigravity.
- **A lens keeps its own model.** In Claude Code, an `Agent` call's `model`
  overrides the one in the agent's file. So while `agent-identity` is on, the
  hook refuses a call to an agent whose name ends in `-lens` if it names any
  `model`, and says to make the call again without it. Every other `Agent` call,
  `scout`'s included, gets no answer.
- **A speed bump, not a gate.** Another spelling gets past it, a command inside
  `bash -c "..."` included, and so does one typed into a shell that is already
  running, which Codex runs no hook for; Antigravity's hook reads a typed line,
  though not one sent a few characters at a time. **When the hook itself fails,**
  Claude Code and Codex block the call: the pact's entry sets
  `"onFailure": "block"`, so a hook that can't start, crashes or runs past 15
  seconds stops every call it matches: every shell call, and in Claude Code
  every `Agent` call too. [The way out](#when-the-guard-blocks-every-call) is
  yours to take, in your own terminal. That holds from Claude Code 2.1.295 and
  Codex 0.173.0; an older Claude Code ignores the field and lets the call
  through. Antigravity has no such field: there a hook
  that Antigravity can't start or that runs past 15 seconds lets the command
  through. A missing `node` or a crash the wrapper doesn't catch blocks every
  shell call there too: the hook's own command answers for it on macOS and
  Linux, and the launcher on Windows.
- **Refusals.** A hooks file that is not strict JSON, holds its hooks in another
  shape, or sits behind a link refuses the dry run, and `settings.json` refuses
  `hooks-shape` if `hooks` is not a map or `hooks.PreToolUse` is not a list. A
  pact entry (or Claude `PreToolUse` `matcher`) changed since the install is
  drift.
- **Off.** Turning both `cleaner` and `agent-identity` off, or taking the
  harness out of the install list, removes the hook entries (merging
  `settings.json` before deleting `.pact/guard/` files), and removes
  `.pact/guard/` once no harness takes it. Do that and apply at the newer commit
  before you roll back to a commit without the guard or without `claude.mjs`.

### When the guard blocks every call

A session whose guard hook fails can't repair it, and most of the messages
it shows don't say what to do:

- Claude Code: `failed; blocking because onFailure is "block"`;
- Codex: `PreToolUse hook failed. This hook is configured to block continuation
  on failure.`;
- on Windows, with no Node on the app's `PATH`: `The pact's guard could not
  start` in Claude Code, `The pact's guard failed (launch)` in Codex, each with
  `run the pact's dry run`, which doesn't fix this case;
- Antigravity, on macOS and Linux: `The pact's guard could not run`, with what
  to do; on Windows, `The pact's guard failed (launch)`.

Open your own terminal, outside the app, in your home folder:

1. **Run `node --version` first.** The hook starts plain `node`, from the `PATH`
   the app was started with. If Node is gone, or the app was started without it
   on its `PATH`, put it back there and restart the app. Installing the pact
   again doesn't fix this: it finds nothing to do, or writes the same entry.
2. **Run the install,** and answer `y` if it asks:

   ```sh
   npx @mephistopheles4/the-pact@latest
   ```

   If you install from a clone, run its dry run and apply there instead.
3. **If it reports drift,** it asks nothing and changes nothing: a guard file was
   changed or deleted. [Updating later](#updating-later) says how to clear that;
   then run the install again.
4. **Start a new session.** If Codex's entry changed, trust it again in `/hooks`.

To work in one session meanwhile, start it with its hooks off, yours included:
`claude --settings '{"disableAllHooks":true}'` or `codex --disable hooks`. That
session runs unguarded.

## What Antigravity doesn't do

Seen on its command line, agy 1.2.14, on Windows
([the probe](log/older.md#antigravity-agents-skills-the-guard-and-the-probe)), and updated for agy 1.5.31
([the browser probe](log/2026-12-18-behaviour-lens-browser-and-auto-mode.md)),
and re-checked on agy 1.6.1 ([the re-check](log/2026-12-20-antigravity-limits-re-verified.md)), its agents'
tools again on agy 1.6.3 ([the search server](log/2026-12-24-antigravity-search-server.md)):

- **It gives an agent no search or web page tool.** An agent reads only files it
  can name (seen on agy 1.6.3), so the pact brings its own search: each
  read-only agent's file starts `~/.pact/tools/search-mcp.mjs`, an MCP server
  with two tools, `grep` and `glob`. It searches the folders open in Antigravity
  with git, leaves out what `.gitignore` names, and never searches your home
  folder, a folder above it or a drive's root. It runs outside Antigravity's
  terminal sandbox, and asks nothing before a search. It needs git on `PATH`.
  behaviour-lens doesn't get it: it searches from its shell. A home path holding
  a character the install won't write into an agent file, such as an apostrophe,
  leaves the search out, with a `WARN:`.
- **Every agent gets tools its file doesn't list:** `send_message`,
  `manage_task`, `list_resources` and `read_resource`, and `call_mcp_tool` for
  the MCP servers it can reach. A lens's `manage_task` was refused its session's
  program.
- **behaviour-lens can write through an MCP server.** Through `call_mcp_tool`,
  an agent calls any tool of any MCP server the session has, one that writes
  included (seen on agy 1.6.1). The install renders `inheritMcp: false` into
  every other agent, which leaves it the pact's search server alone (seen on
  agy 1.6.3, Windows); behaviour-lens keeps the session's servers for its
  browser checks.
- **A session can still start your commands,** by reading the skill's file with
  a shell command. Don't take what it starts as your word for an
  install apply: nothing enforces that.

## Roll back to an older version

To go back to a release, 1.1.0 or later, you need no checkout and none of the
four commit checks below: [run that release](#roll-back-to-a-release). The
rest of this section is for rolling back to a commit.

**To a release or commit before the two empty git keys (PACT-507), with `agent-identity`
on.** Set `agent-identity` to `false` and apply at the newer version first,
then roll back and turn it on there. An older installer doesn't know
`GIT_CONFIG_COUNT` and `GIT_CONFIG_PARAMETERS`: it leaves them, empty, and the
next upgrade takes them for yours and refuses. If you already rolled back,
delete the two empty keys by hand from `env` in `~/.claude/settings.json` and
from `[shell_environment_policy.set]` in `~/.codex/config.toml`. Run the
rollback from your own terminal: an older installer refuses to start in a
session that still holds the keys.

**To a commit before the tier table's Light column (PACT-429).** An older
pact refuses a tier with `light` in `~/.pact/builder.json`, and a stage set to
run on the light model. In Scriptorium, set each such stage to another model and
each light effort back to `low` for every app, and save. If `builder.json` still has a
`"light":` line under `tiers`, delete it, and the comma that ends the line above it if
`}` now follows. Then open each file in `~/.pact/presets/` that
you want to keep using: delete every `"light":` line under `tiers` in the same way, and
change each stage's
`"model": "light"` to `"plan"` or `"build"`. Your rules file's tier table then has no
Light column.

**To a release or commit before Article (PACT-513), 1.4.0 included.** An older pact refuses a playbook with
`notes`, in `~/.pact/builder.json` and in your own presets, and a save that changed
any workflow wrote Article's notes there. In `~/.pact/builder.json`, and in each file
in `~/.pact/presets/` that you want to keep using, delete the whole entry with
`"id": "article"` from `playbooks`, and the `"notes":` line of any playbook of your
own. Where a comma then stands before a `}` or a `]`, delete it too. If
`~/.pact/blocks/workflow.md` has an Article row, delete that row. The older installer
backs up and removes Article's two files itself.

**To a commit before Antigravity's agents were named in its rules (PACT-384).**
An older installer refuses an entry under `harnesses.own` that holds
`agentModelNames`. Take that field out of `~/.pact/config.json` first.

**To a commit before the pact's packages (PACT-290).** An older installer
knows nothing of `~/.pact/deps` and leaves it. Delete that folder by hand
after the rollback; nothing older reads it.

**To a commit before Codex and Antigravity hand-off hooks (PACT-360).** Set
`"auto-compact-window": 0` and apply at the newer commit first: that removes
the `session.*` hand-off hook entries and the pact's `~/.pact/handoffs` entry
from `[sandbox_workspace_write].writable_roots` in `~/.codex/config.toml`
(leaving any entry you added yourself). Then restore your
`auto-compact-window` value if you want it on Claude Code and roll back.

**To a commit before the usage hook's install.** An older
installer leaves the pact's `statusLine` and usage hook entries in
`settings.json`, calling a script it takes out. First set
`"usage-pause": false` and `"auto-compact-window": 0`, since the two hooks share
their entries, take `usage-pause-session` out, and apply at the newer commit:
that removes them and puts your own status line command back. Then take both
keys out of the configuration and roll back.

**To a release or commit before the guard blocked on failure (PACT-356), 1.2.0
included.** An older installer doesn't recognise the guard's entry in Claude
Code's `settings.json`. Turning the guard off there would delete its scripts and
leave the entry, which then blocks every shell call. Take `signet` out of
`tools`, set `agent-identity` to `false`, and apply at the newer version first.
Then roll back and turn on what you want there. If you already rolled back, take
the `PreToolUse` hook that calls `.pact/guard/claude` out of
`~/.claude/settings.json` by hand.

**To a commit where the agent app works on one account only (PACT-304).** With
`agent-identity` on, put back what gh-app-auth's setup wrote, with the one
command in [Rolling back](agent-identity.md#rolling-back), then run the older
version's dry run and apply. An older version refuses the newer config.

**To a commit before gh-app-auth.** Turn `agent-identity` off and apply at the
newer commit first, keep the old gh-app keys until the app has worked in every
harness you use, and follow [Rolling back](agent-identity.md#rolling-back).

**To a `claude/` commit using `~/.pact`.** Rolling back to a commit before the
payload moved from `claude/` to `pact/` runs that commit's installer against
its `claude/` folder: `plan` deletes `.pact/builder/pact/*` and restores
`.pact/builder/claude/*` with no drift errors. An older installer without
kit-folder cleanup may leave harmless empty directories under
`~/.pact/builder/pact/`; you can delete them manually or leave them until you
re-upgrade to `pact/`.

**To a commit that installs into `~/.claude`.** Such an installer knows
nothing of `~/.pact`. In one sitting, with no other session running:

1. If `clef` is on, stop and remove it ([clef.md](clef.md)). Turn
   `agent-identity` off and apply.
2. Set `"harnesses": {"install": []}`, run the dry run and apply, which removes
   every recorded file and settings entry.
3. Check that `~/.pact/install.json` lists no file and no entry, and that each
   file the dry run named is gone.
4. Take the `harnesses` key out of your configuration, which an older installer
   refuses. Delete `~/.pact/scriptorium.html`. Move what you moved in the
   one-time removal back from `~/.pact/` to `~/.claude/pact/` (`handoffs/` to
   `handoff/`), and your hand copies back from `~/.pact/backups/hand-copies/`.
5. Do the checks and steps below, applying nothing more at the newer commit
   (that reinstalls the pact). Then turn `agent-identity` on at the old one.

Done when the older install's dry run shows no drift. The paths in the rest of
this section are that older layout's: `pact/` and the record,
`.pact-install.json`, both under `~/.claude`.

An older pact installs with that commit's own installer. Rollback is
supported only to commits on the published `main` from the Node install's
cutover (commit `6821d68`) on. Before you check a commit out, check it,
with no checkout:

1. **Resolve it to its full id:** `git rev-parse --verify "<commit>^{commit}"`.
   Run every check below on that id.
2. **It holds the Node installer:** `git cat-file -e <id>:gates/install.mjs`
   succeeds or, for a commit from before `gates/`,
   `git cat-file -e <id>:gate/install.mjs` does.
3. **It descends from the cutover:**
   `git merge-base --is-ancestor 6821d68f002b2e5307332ba067c049e403f950b0 <id>`
   succeeds.
4. **It is on the published `main`:** after
   `git fetch https://github.com/mephistopheles4/the-pact.git main`,
   `git merge-base --is-ancestor <id> FETCH_HEAD` succeeds.

If any check fails, don't check the commit out, and never run, or let a
session run, an installer from it: nothing prompts before such an installer
runs (the threat model's class The pact gets loosened). A commit that passes: do the steps below at the
current commit first, then check it out.

**Rolling back to before `pact/review.md` existed.** The install at the parent
of the commit that added it deletes `pact/review.md`, which its payload lacks,
and overwrites `CLAUDE.md` with the rules it held. Run its dry run first and
check that it lists exactly those two.

**Take out what the older pact doesn't know, first.** An older pact refuses a
configuration key or value it doesn't know, and its dry run names each one:
take out what it names, then run it again. The older the commit, the more it
refuses. What an old enough pact refuses:

- an edit to `tiers`, `sensitive`, `workflow`, `lenses`, `qualities` or
  `cost-limits`. A pact from before configuration edits existed refuses a
  file that has any, `moves` included, so empty the edit list for it;
- `usage-pause-session`, `checkpoint-stops` (in a configuration, a project's
  or a builder file's `settings`), and `"usage-pause": false` (set a number,
  or take the key out);
- an agent setting: a model other than `opus` or `sonnet`, an effort above
  `high`, or any setting for `scout`; a pact from before agent settings
  existed refuses an `agents` key at all, and the first to take one refuses a
  setting for any lens but `integrity-lens`;
- the keys `skills` (in a configuration or a builder file), `tools`, `commands`,
  and `commandsOff`. An older install deletes what its own payload lacks: the poster,
  flat commands the record lists, and the builder kit; however, a pre-namespaced
  installer only matches flat `.claude/commands/<name>.md` entries and skips
  `.claude/commands/pact/*.md` (including `commands/pact/scriptorium.md`), leaving
  `~/.claude/commands/pact/` on disk. An older pact also refuses `commandsOff` and
  refuses newly added default commands if named in `commands`: remove `commandsOff`
  (and any newly added command names in `commands`) from `~/.pact/config.json` before
  rolling back, and delete `~/.claude/commands/pact/` manually afterwards. At a
  commit from before the builder kit, a configuration that lists `scriptorium` in
  `commands` refuses;
- in a project's configuration, the `costLimits` key (`project-key`) and the
  `enough` and `enoughCosts` fields (`project-qualities`); in a builder file,
  the `costLimits` key and an Enough on a quality row;
- `efforts` in a `harnesses.own` entry;
- a harness's own effort in brackets in the `sensitive` key's `plan` or `build`
  (`config-sensitive`): take the brackets out. An older pact installs a tier or
  workflow table with one as written, and nothing there explains it, so take
  those out too;
- `setup-offer` in `settings`: take it out;
- `password-manager` in `settings`: run `signet forget` for each provider set
  up with 1Password, and for each custom provider, then take it out;
- `sensitive` in `~/.pact/config.json`: an older pact refuses it as an unknown
  key. Take it out, or save again from the older pact's Scriptorium page, which
  writes an edit to the `sensitive` part instead;
- `workflows` in `~/.pact/config.json` (plus any custom `blocks/workflow-*.md`
  files): an older pact refuses `workflows` as an unknown key and leaves
  `~/.pact/workflows/` on disk until deleted.

One thing an older pact does not refuse: an Enough column in a Qualities
block. A pact from before the Enough column installs that text as written, and
the column then names costs no part defines, which an older lens reads with no
one rule and no security bar. If the commit you roll back to predates the
column, remove it first.

**The `clef` tool.** A pact from before `clef` refuses it on the `tools` list. If `clef` is on, run `clef stop` and `clef remove --yes` first (see [clef.md](clef.md)), take `clef` off the list and apply at the newer commit, then roll back. The clef folder, `pact-clef/`, is not the install's and stays unless you remove it.

**The `decision-model` key.** A pact from before it refuses it: take it out of the configuration, then roll back.

**The coverage hint.** If your configuration still names it, `coverage` in `tools` or `"decision-model": "jev"`, take both out before you roll back. A pact from before the hint refuses them. A pact that still has the hint turns it back on, and with `jev` sends findings to TypeSafe again.

**The key store's package (`signet`, `linear-app`).** A pact from before `@napi-rs/keyring` reads and writes the store as before: on Windows and macOS it uses the same items, and on Linux it uses the old-name items, which this pact keeps current. The new-name items stay in the Secret Service unseen. After a `forget` or a rotation under the older pact, the new-name item still holds the old token until a newer pact reads or forgets that target; to remove them while rolled back, run `secret-tool clear service the-pact/<namespace>` (`signet` or `linear-app`) until none is left. A token you rotate under the older pact is picked up when you roll forward again, since the old name decides.

These settings leave rules or files that an older installer can't remove. For
each, turn it off and apply at the newer commit first, then take its key out
of the configuration:

- **The cleaner** (take `cleaner` out of `tools`): an older installer never
  removes its deny rules or its
  ask rules, so they would stay in `settings.json`, where they look like your
  own. Nor does it remove `~/.codex/rules/pact-cleaner.rules`. An older pact
  that has the cleaner knows only two of the four ask rules, and would leave
  the two that name `cleaner.mts`. Do the same before you roll back to one,
  then put `cleaner` back on the list.
- **The poster with Antigravity** (take `poster` out of `tools`): an installer
  from before PACT-390 doesn't recognise the poster's allow rule in
  Antigravity's `settings.json` and `config.json`, so it would stay there.
- **`agent-identity`** (set it to `false` and apply at the newer commit first):
  an older installer doesn't know this one's `env` keys, its gitconfig, its
  record or its guard rows, so turning it off at the newer commit removes the
  `env` keys, the agent gitconfigs, `github.json`, `identity.json`, Claude
  Code's `PreToolUse` hook entry, the guard's identity rows and the rules
  file's line cleanly before checkout. gh-app-auth and its keyring items stay;
  the older pact never calls them. [Steps](agent-identity.md#rolling-back).
- **The auto-compact window and the usage hook** (set `auto-compact-window` to
  `0` and `usage-pause` to `false`, and take `usage-pause-session` out, then
  apply at the newer commit first): an older
  installer doesn't recognise the pact's hook entries, so it keeps them and
  deletes the script they call, and every session would call a missing file.
  Stop if `settings.json` still holds a hook that calls
  `pact/hooks/run.mjs` or `pact/hooks/compact-handoff.mjs` after that apply;
  the older installer's own warning about any `hooks` key is not that. With
  their keys taken out, both hooks are on by default at an older commit that
  has them; set your own values again after that install.

With no configuration of yours, a pact from before the default configuration
renders the pact's plain text again in place of the default. Its dry run names
the last install's configuration digest, then says no configuration, lists
`CLAUDE.md` under Overwrite and the default's kit files under Delete, and
prints no line naming the `workflow` part.

**For a commit, then check out.** Check out exactly that id and run only the
installer check 2 found, `gates/install.mjs` or `gate/install.mjs`, dry run first.

**Backups.** A rollback to a commit from before backups existed takes no
backup and prunes none, so copy what you want to keep first, and delete
`pact/backups` by hand once you are sure. An older installer never touches
`pact/backups` unless the install record was rewritten to list a path there
(the threat model's class The pact gets loosened).

Every Node install reads and writes the same install record, so an older one
can follow a newer one. An older commit's install adds back to your
`settings.json` any ask rules it held. When you return to the newer pact, its
install takes out the 56 it knows. After returning from an older commit that added them,
also repeat the removal by hand in step 5.

### Roll back to a release

Take out of your configuration what the older pact doesn't know, as above. With
`agent-identity` on, first do the step above for the two empty git keys. For
1.2.0 or older with `agent-identity` on, also run the one command in
[Rolling back](agent-identity.md#rolling-back). Then run `npx @mephistopheles4/the-pact@latest --release vX.Y.Z` from your home folder. It is behind
your last install, so it asks nothing: read its dry run, then type the apply
line it prints.

## Known limits

- **Two installs at once** are not guarded. Run one at a time.
- **A mapped drive or a link to a network share** passes the path checks:
  only a path typed as a network or device path (`\\server\share`, `\\?\`)
  refuses.
- **The leftover work folders** of a stopped install stay until you delete them
  (step 4).

## Undo an apply

Do this yourself, not through a session: a session that reads a copy of your
settings, or of Codex's `config.toml`, holds any key in it in its context. The
script has no undo command. Each
backup in `~/.pact/backups/` undoes one apply (step 3):

1. **Pick the backup,** one whose name an apply you ran printed. To undo more
   than one apply, go newest first, back to the one you want, and do steps 3 to
   6 for each in turn.
2. **Know what it undoes.** A copy-back puts each listed file back as it was
   before that apply, losing any edit made to it since, including what Claude
   Code writes to `settings.json`, such as permission rules, and a hook you
   added to a hooks file.
3. **Check its `manifest.json` before you act on it,** and stop on any
   failure:
   - each path is relative to your home folder, with forward slashes and no `..`,
     and names its harness;
   - each path is in [What a backup can list](#what-a-backup-can-list), or is
     your own harness's rules file, a file in its agents, commands or skills
     folder, or the `hooks.file` it names under `harnesses.own` in
     `~/.pact/config.json`;
   - none is under `.pact/blocks/`, `.pact/presets/`,
     `.pact/backups/`, `.pact/handoffs/`, `.pact/config.json`,
     `.pact/builder.json`, `.pact/last-setup.json` or a `.credentials` file, the paths the install
     never touches;
   - each `was: file` copy's SHA-256 matches its entry, by `sha256sum` or
     `shasum -a 256`, or `Get-FileHash` in PowerShell (compare ignoring case);
   - each `was: link` entry is a skill's name in a skills folder, and its
     `target` is `.pact/skills/` and that name;
   - each `was: absent` path, other than `settings.json` and
     `install.json`, is listed in your current
     `~/.pact/install.json` (a shared file under its `entries`; a skill under
     its `links` or, where the folder was copied, as files below that path in
     its `files`), or is marked *not in the record* in
     [What a backup can list](#what-a-backup-can-list), so a planted
     entry can't have you delete a file of your own. Whatever could plant one could also rewrite the
     record, so this narrows that path rather than closing it (threat model, The pact gets loosened).
     A hooks file is listed even if it already held your hooks, so step 5
     keeps one that holds more than the pact's.
4. **Copy back each `was: file` entry:** `<backup>/<path>` to
   `~/<path>`. If the skill folder a file goes into is a link now, take the
   link out first, as step 5 removes one, or the copy lands in
   `~/.pact/skills/`. Keep `settings.json`
   readable only by you: copy with `cp -p`, or run `chmod 600` after, on Linux
   and macOS. A shared file has its own way back in
   [What a backup can list](#what-a-backup-can-list): follow that instead where
   it says to change only the pact's entries. Read a hooks file's copy before you
   copy it back, and stop on a command that neither you nor the pact set.
5. **Delete each `was: absent` path** that is there. From Codex's,
   Antigravity's or your own harness's hooks file, take out only the hook whose
   command runs a script in `~/.pact/guard/`, with any group and key that leaves
   empty. Delete the file only if nothing but `{}` is left; else stop on a
   command in it that neither you nor the pact set. A skill link goes as a
   link, never through it: `rm "$HOME/<path>"` on Linux and macOS,
   `cmd /c rmdir "$HOME\<path>"` in PowerShell, with the path's slashes turned
   to backslashes, and no `-r` or `/s`. In a copied skill folder, delete the
   files your record lists, then the empty folders. For another shared file, do
   what its row in [What a backup can list](#what-a-backup-can-list) says.
6. **Make each `was: link` entry again:**
   `ln -s "$HOME/<target>" "$HOME/<path>"`, or
   `New-Item -ItemType Junction -Path "$HOME\<path>" -Target "$HOME\<target>"`
   in PowerShell.
7. **Run the dry run** to check, and read it before you start any session: it
   shows no drift, its `Last install:` line names the commit in the name of the
   next-older backup, the apply before the oldest one you undid (after undoing
   a first install it reads as a first install), and
   no `settings.json` warning names a command-running key you didn't set. Stop
   on one.

### What a backup can list

A path ending in `/` stands for the files the backup lists in that folder; your
own files there are never listed. Each of these is copied back or deleted whole:

| Path | What it is |
| --- | --- |
| `.pact/` | the pact's files and the install record |
| `.claude/CLAUDE.md`, `.codex/AGENTS.md`, `.gemini/AGENTS.md` | each harness's rules file |
| `.claude/agents/`, `.codex/agents/`, `.gemini/config/agents/` | the pact's agents |
| `.claude/commands/` | the pact's commands |
| `.agents/skills/`, `.gemini/config/skills/` | the skill links, or the copied skills |
| `.codex/rules/pact-cleaner.rules` | Codex's rules for the cleaner; *not in the record* |
| `.codex/rules/pact-identity.rules` | Codex's rules for the agent's app; *not in the record* |

Under `.pact/`, the agent-identity step's files are *not in the record* either:
`github.json`, `identity.json` and the files in `gh-app-auth/`. A backup can
list one as `absent` that was never made: with nothing at the path, there is
nothing to do.

You share these with the pact, or with a program that writes to them. Where the
backup lists one as `absent`, take out only the entries its row names, and
delete the file only if nothing else is left in it, unless the row says
otherwise:

| Path | How to put it back |
| --- | --- |
| `.claude/settings.json` | copy it back; if it was `absent`, delete it, with anything Claude Code wrote there since |
| `.codex/hooks.json`, `.gemini/config/hooks.json` | copy it back, once you have read it; if it was `absent`, take out the pact's hooks, as step 5 says |
| `.pact/gh-app-<harness>.gitconfig` | change only the part down to the `# pact: the lines below are yours` line, to match the backup's copy, or, if it was `absent`, take that part out; *not in the record* |
| `.codex/config.toml` | never copy it back, which would undo what you or Codex wrote since, such as a tighter approval setting. Change only the pact's entries to match the backup's copy: the keys the pact set under `[shell_environment_policy.set]` (your record lists them), `allow_login_shell`, an older install's `shell_environment_policy.ignore_default_excludes` line, and the `.pact/handoffs` path in `writable_roots` |
| `.gemini/config/config.json` | never copy it back, since Antigravity keeps your own grants in it. In `userSettings.globalPermissionGrants.allow`, change only the grants that name a `.pact` path or `gh app-auth`, and the `read_file` ones for `.pact` and Node's folder, to match the backup's copy, once you have read it. Stop on a grant that neither you nor the pact set; *not in the record* on Windows |
| `.gemini/antigravity-cli/settings.json` | never copy it back: change only the same grants, in `permissions.allow`, and `statusLine`, to match the backup's copy, once you have read it. Stop on a `statusLine` command or a grant that neither you nor the pact set; *not in the record* when it holds the grants alone |
| `.config/gh/extensions/gh-app-auth/config.yml` | copy it back; if it was `absent`, delete it. It is gh-app-auth's settings for Antigravity's app; *not in the record* |

With agent-identity on, gh also holds the program gh-app-auth, which no backup
copies. To take it out, run `gh extension remove app-auth`.

**Full uninstall.** If you use `signet` or `linear-app`, first run its `forget`
for each provider ([signet](signet.md), [linear-app](linear-app.md)), since the
next step deletes the tool that clears its saved login. Then set
`agent-identity` to `false` and `tools` to `[]` in `~/.pact/config.json`, and
apply. That takes out what your record doesn't list: Codex's two rules files,
which let commands run with no prompt, Antigravity's command grants, and the
agent-identity step's files but gh-app-auth's own, which stay
([Turning it off](agent-identity.md#turning-it-off)). Check that both rules
files are gone, and delete by hand one you reach through a link, which the
install leaves. While `agent-identity` is off, each install names in a `WARN:`
line a rules file or a command grant that is still there. Antigravity's `read_file` grants go as the two rows for its
settings files say. If you can't apply, go
through each path marked *not in the record* in
[What a backup can list](#what-a-backup-can-list) by hand, as its row says for
one that was `absent`. Then pick the oldest backup that lists `install.json` as
`absent`, the first by name: your first install's. Run step 3's checks on it
while your current record is still there; there, a `was: absent` path your
current record doesn't list passes if it isn't on disk, and one that is on disk,
unlisted and not marked *not in the record* is yours to leave alone. A backup taken after you moved the record
aside (Updating later) is not your first install's: if every such backup was
taken that way, or you deleted the first one, follow Installed before backups.
Then remove what your current record lists, a guard added by a later apply
included: every file under `files`, every skill link under `links` (as step 5
removes one), the pact's hook in each guard hooks file under `entries` (as step
5 does), the pact's entries in each other shared file, and
`.pact/install.json`. Hold each path to step 3's first three checks, and each link
to a target of `.pact/skills/` and its name, and stop on any other. Delete the
folders a copied skill leaves empty. Then do
steps 4 to 6 with that backup. A path under the removed record's `files` (note
them before you remove it) that the backup doesn't list may have been yours
before a later apply: where the oldest backup listing it says
`was: file`, check that copy as step 3 does and copy it back as step 4 does. Then
do step 7. Step 4's restored `settings.json` takes the
pact's hook entries and `autoCompactWindow` out with it; had you no backup of
it, remove the entries that call the deleted script by hand. If you had no `settings.json` before, step 5
deletes it, with anything Claude Code wrote there since.

**Installed before backups.** Start with the first apply Full uninstall names.
If no backup in `.pact/backups/` lists
`install.json` as `absent`, or each one that does was taken after you
moved the record aside, your first install predates backups. Put
back your own copies of your rules file, settings and agents. With no copy of
`settings.json`, edit it instead: remove the keys the dry run listed under
`settings.json:` and the lines of the `auto-compact-window:` block, or set them
back, `permissions.defaultMode` above all, and take out the hook entries that
call `.pact/hooks/run.mjs`, `.pact/hooks/compact-handoff.mjs` or
`.pact/guard/claude` (that one blocks every shell call once its script is gone),
and `autoCompactWindow`. Then
remove what your record lists, as for a full uninstall, but no file you just put
back.

Start a new session to load the change.
