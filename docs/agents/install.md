# Installing, and changing what installs

Read this before you install, roll back, change configuration, tools or a project install, or touch the builder page. `AGENTS.md`'s "Installing the pact" gives the go-ahead and dry-run-first rules; [install](../install.md) is the owner's how-to; this adds what a session needs.

<!-- toc -->

- [Changes here reach every project](#changes-here-reach-every-project)
- [Releases](#releases)
- [Rolling back](#rolling-back)

<!-- /toc -->

## Changes here reach every project

`pact/` is a payload, not documentation. Once installed, an edit there changes
how every session in every repo behaves. So:

- **Install with [`gates/install.mjs`](../../gates/install.mjs)**, never by
  copying files by hand. The script installs from the clone, not through a
  symlink, so a checked-out branch is never live until you install it. A
  direct edit to `~/.claude/` or `~/.pact/` drifts from the repo.
- **The dry run** runs from the repo root, on Node 24.15 or later, with
  `NODE_OPTIONS` cleared: `$env:NODE_OPTIONS = $null; node gates/install.mjs`
  in PowerShell, or `env -u NODE_OPTIONS node gates/install.mjs` in a POSIX
  shell. It prints the files it would overwrite, add and delete, whether
  live files drifted since the last install (it compares them with
  `~/.pact/install.json`), the commit it would install, and the apply
  command to run next. Drift waits for the owner: never overwrite it.
- **The install is gated.** A small bootstrap stages HEAD's files (never the
  working tree) in a temp folder and starts the runner from there, so every
  check runs committed code. The runner writes a plain copy of
  the staged files beside them (`gates/plain-copy.mts`): each `.mts` script as
  `.mjs`, its types blanked out and its loads pointed at `.mjs`. It runs the
  pact's own check, seam A, on that copy, and copies only the files that check
  listed. It refuses
  when the check fails or can't run. The dry run shows the Node it used
  and whether the gate changed since the last install. The gate checks
  install mechanics only: what each file is and where it goes, that each
  agent file still parses, the text scanner, and the settings overlay. What
  the pact's files say is vetted like any skill, by the owner reading them.
  Gate tests: [gate tests](gate-tests.md).
- **The pact's packages** (`pact/deps/`) install with Node's own npm, from its
  cache only: the dry run into its stage, the apply into
  `~/.pact/deps/node_modules`. A `deps-not-cached` refusal names `--fetch`,
  which lets the dry run fetch from the registry its `Packages:` line shows.
  `--fetch` is the one step that reaches the network: when the owner asked for
  the pact install, it runs without a second yes, and the session says which
  registry the `Packages:` line showed. An install a session decides on by itself
  waits for the owner. Through a
  release, the refusal names the `npx` command with `--fetch`, which the
  bootstrap passes to the clone's dry run.
  [The pact's packages](../install.md#the-pacts-packages).
- **`--apply` refuses** on drift or a dirty working tree, and needs `--commit`,
  the full commit id the dry run printed; it refuses if HEAD names another
  commit. The dry run prints the whole apply command; run it as printed.
- **The script confirms the hashes.** After `--apply` it re-hashes every live
  file against the bytes it checked and installed: the rendered bytes for the
  rules file and the work file, and the repo copy for every other file. In a file
  shared with the owner it reads the pact's own entries only. It exits non-zero on a
  mismatch. Check that it exited zero.
- **Read a backup by its manifest only.** Each apply backs up what it replaces
  into `~/.pact/backups/`, and a backup can hold a copy of
  `settings.json` or of the agent app's files. A session checks one only by reading its `manifest.json`
  and comparing hashes with a hash command; it never opens a copy, and posts
  only the verdict and counts. An undo is the owner's, by hand
  ([Undo an apply](../install.md#undo-an-apply)).
- **It deletes only pact files:** those the last manifest lists that the repo
  dropped. Your own agents and skills are never touched. An agent file the
  pact didn't write, or one changed since it wrote it in more than its line endings, is yours: the
  dry run lists it under "Yours, left as is", and the install never overwrites,
  deletes or records it. Delete your file to get the pact's back.
- **Never commit `pact/rules.source.md`.** The install makes it from
  `pact/rules.md` for the builder kit, and a commit that holds one refuses
  (`rules-source-in-tree`).
- **Text for some harnesses only** sits between `<!-- pact:if <capability> -->` or
  `<!-- pact:unless <capability> -->` and `<!-- pact:end -->`, and
  `<!-- pact:models -->` becomes the line that names the harness's models. Blocks
  don't nest. One that names an unknown
  [capability](../install.md#a-harness-description), or doesn't close, refuses
  (`render-block`). Every harness's skills come from one folder, `~/.pact/skills`,
  so a command's block counts a capability only when every harness that reads the
  folder has it.
- **Configuration.** With no `~/.pact/config.json`, a home install
  renders the pact's default from `builder/default-config/`.
  The owner's settings live in `~/.pact/config.json`
  (example: [`examples/pact-config/config.json`](../../examples/pact-config/config.json)).
  Its edits to open parts take their text from block files in
  `~/.pact/blocks/` (examples:
  [`examples/pact-config/blocks/`](../../examples/pact-config/blocks/)).
  The installer reads them, never writes, deletes or lists them, and renders
  them into the rules file and the work file. The dry run's Configuration block shows each
  file's hash and whether it changed since the last install, the configuration
  digest, the full rendered hash, and one warning per value set and per part
  edited. When a configuration applies, `--apply` needs that full rendered hash
  handed back as `--rendered-hash <hash>`, and refuses if it does not match this
  run's render.
- **Sensitive work is data.** The `sensitive` key holds the labels, the route
  and the stage of its one later offer. The route's cells, like a tier's, may
  give a harness its own effort in brackets; `parseChoice` in `gates/shared.mts`
  reads a cell for the renderer, the builder and the page. The key refuses a
  name that is neither in `harnesses/known.json` nor in `harnesses.own`. The renderer fills the labels and the
  tier into the paragraph above the stage table of each workflow with a
  `Sensitive route` column: the shipped files, the configuration's own, and a
  stage table an edit puts in the rules file. The wording lives in
  `sensitiveParagraph` in `gates/shared.mts`, and a test holds the shipped
  files in `pact/workflows/` to it, so change them together. The dry run names
  each shipped file the key or an edit changes. The install checks each one's
  source against the commit and its output against the reported hash.
- **The parts Scriptorium builds.** Seven parts, `moves`, `tiers`,
  `sensitive`, `workflow`, `lenses`, `qualities` and `cost-limits`, can be
  edited in the home configuration only; a project configuration may edit no
  part. An edit to any of the six but `moves` gets
  the dry run's security-defaults line, before every other warning: it names
  the parts and says whether the configuration changed since the last
  install. A Qualities edit with no Enough column gets a note line after
  it: the Cost limits then limit the review itself. The
  `usage-pause-session` setting sets the 5-hour session limit beside the
  weekly `usage-pause`; unset, the rules file has no session line.
  `usage-pause` also takes `false`, which renders no weekly line. While either
  line is set, seam A gets `--usage on` and `.pact/hooks/usage-pause.mjs`
  installs; `compact-handoff.mjs` follows `--compact` alone, and `run.mjs`, the one
  script the hook entries start, either flag. In Claude Code
  the merge gives the pact's entries on two events the usage lines and sets `statusLine`, wrapping
  an owner's command (base64url after `--wrap`); off, or with Claude Code taken
  out, it unwraps the command and puts the owner's `statusLine` back. Codex and
  Antigravity get `pact-usage` entries in their hooks files, and the
  Antigravity CLI's `settings.json` the same wrapped `statusLine`, stacked,
  each a keyed entry beside the guard's. Rolling back
  past any of these is in [install](../install.md#roll-back-to-an-older-version).
- **The cleaner's rules.** With the cleaner on, the install adds its sixteen deny rules
  to `permissions.deny` and records the ones it added
  in the record's `entries`; with it off, the install removes only rules both
  recorded and on its list.
  `parseRecord` refuses `entries` that are not a list of settings entries. The install adds `CLEANER_ASK`'s four
  rules (`*cleaner.mjs*remove*--override*` and the same for `cleaner.mts`, each as a `Bash(...)` and a `PowerShell(...)` rule) to
  `permissions.ask`, recorded the same way; `cleanerAskPlan` is `denyPlan`
  over the ask list, and `mergeSettings` applies it after the retired-ask filter. With `settings.json` not strict JSON and the
  cleaner on, a `WARN:` line names all four. Each plan filters its record
  by its own list. `TERMINAL_ASK` (`mcp__terminal__run_in_terminal`, ADR 0194) is planned the same way by
  `terminalAskPlan`, on while Claude Code is in, and recorded beside the cleaner's ask rules; `joinPlans`
  hands both to the merge. Neither list is in the overlay or the allow-list. The ask rules' misses are listed in ADR 0151. The
  deny rules are a speed bump: a flag before the
  subcommand and a wrapped call get past them.
- **Each switch's deny rules.** `switchDenyPlan` runs one deny plan per switch
  in `DENY_KEYS`: the cleaner's, signet's (its `GUARD_RULES` as `Bash(...)` and
  `PowerShell(...)` rules) and agent-identity's (none today). A row with a
  `mention`, `program` or `anyCase` is the hook's alone and makes no deny rule.
  Signet's are recorded under `signetDeny` and agent-identity's under
  `identityDeny`; each such entry carries its `recordKey`. The cleaner's stay
  under `cleanerDeny`, written as before. Each plan drops only rules that are
  recorded, live and on its own list, so a rule you wrote stays.
- **Retired deny rules.** With the cleaner on or off, an install drops each rule
  in `RETIRED_DENY` (the stop rules, the `claude rm` pair, and the patterns on
  `gh auth`, `--config-env` and signet's names) that is both recorded
  and live, and records none. With
  `settings.json` not strict JSON, the file is left alone and the record keeps
  them until an install can read it.
- **The field check for the deny rules,** run after an apply with the
  cleaner on; a session reports the result: a
  harmless `git branch -D not-a-real-branch` is refused by permission. *On a failure:*
  open an issue with what was seen.
- **The agent identity switch.** Read [agent-identity](../agent-identity.md) first.
  With it on, the apply installs gh-app-auth through gh and reads GitHub as the
  owner and as each app. A session can run that apply: the bootstrap takes the
  session's placeholder login out first, so a 401 from a plain `gh` says nothing
  about it. In Codex or Antigravity, run it outside the sandbox, since gh can't
  reach its extensions and login from inside. The gh-app-auth setup the dry run prints, and the key
  steps it prints, are the owner's to run in their own terminal; the guard
  denies setup in a session. When an organization owns the app, the apply
  prints whose comments count as the owner's words. Give the owner that line,
  word for word, in chat, and ask if the login is theirs: at the first apply
  nothing else checks it. A public record names no login from the
  install's output, and says only that the owner confirmed the account.
- **The retired keys.** `checkpoint-stops` or `setup-offer` set to `true` or `false` in a configuration, a project file or a builder file is ignored, with a dry-run WARN or a page note. Any other value is refused.
- **The auto-compact field checks,** run by the owner in the first sessions after an
  install; a session reports them and does not run them for the owner.
  *Compaction point:* on Windows CLI, a session compacts near 365000 to 370000
  with the hooks installed; fails if it compacts elsewhere. *Nudge and
  hand-off:* a session whose hand-off file is missing or out of date gets the
  nudge past 320000, and in Claude Code with idle compaction on also once from
  about 180000, and writes
  `~/.pact/handoffs/<session id>.md`, and its `.archive.md` when it moves
  finished work there, with no permission prompt; fails on
  no nudge while the file is out of date, a nudge on every tool call or right after an update, or a prompt for the write. *Across
  compaction:* the first turn after compaction shows the "own notes" line and
  the file's text, with its `## Standing yeses` section first, its `### Skills the owner invoked`
  list inside it, and its `## Skills the agent invoked` section second, and the
  summary names the file; fails if any of these is missing. *Surfaces:* the same three on the Desktop Code tab, a `claude --bg`
  session and an Opus session.
  *On any failure:* set `auto-compact-window` to `0` and install, and
  open an issue with what was seen.
- **Agent settings.** The file's `agents` key may set any pact agent's
  `model` and `effort`, `scout` included. The model is any model
  Claude Code takes: an alias such as `opus`, `sonnet`, `haiku`, `fable` or
  `inherit`, or a full or provider model ID: one word, with no space or line
  break, so it stays one frontmatter line. A value YAML can't read
  as text is refused when seam A reads the rendered agent file. The effort is `low`, `medium`, `high`, `xhigh` or `max`. Each
  agent's own file holds its default. The installer renders and installs each
  set agent's file with those two lines changed, and warns about each setting
  in the dry run. No setting is marked, a security-set lens's included: a
  person may run any agent on any model, and the pact does not test the
  settings it doesn't ship. The model is the person's
  own text: the dry run's warnings and the review folder's files carry it, so
  share them by verdict and counts only; the installed notice names a model
  other than those five aliases only as "a custom model".
- **Tools.** The pact's tools live in `pact/tools/`, one file each, on the
  gate's list of tools, `PACT_TOOLS` in `gates/shared.mts`. A tool
  is off unless the home configuration's `tools` list names it, as
  `"tools": ["poster"]`; a project configuration may not hold the list, and
  no preset or shared builder file turns one on. A tool that is on installs
  to `.pact/tools/<name>.mjs`, gets a `WARN` line in the dry run, and fills its
  marked part of the rules file, which stays empty while it is off.
- **The builder page.** [`builder/scriptorium.html`](../../builder/scriptorium.html)
  builds a configuration without writing JSON. Its own script is
  [`builder/scriptorium.mjs`](../../builder/scriptorium.mjs): edit it there,
  never in the page. After a change to it, a module it
  bundles (such as `builder/save-core.mts`), the pact text, the renderer's
  lists, the example blocks or a preset in `builder/presets/`, run
  `node builder/build.mts` to refresh the page; a gate test fails until you do. After a change to the pact text, the builder or
  `builder/presets/level-3-full.json`, also run
  `node builder/default-config.mts` to refresh `builder/default-config/`, the
  pact's default configuration; `--check` exits 1, and a gate test fails,
  while it is stale. Each file in `pact/workflows/` must equal what
  `builder/parts.mjs` compiles from `DEFAULT_PARTS.playbooks`, so change both
  together; `software-delivery.md` must always be there. How the page works for
  its user is in [Scriptorium](../scriptorium.md). A
  person's own builder comes from the `/pact:scriptorium` (`pact-scriptorium`) command
  ([`pact/commands/scriptorium.md`](../../pact/commands/scriptorium.md)),
  which every install puts in place with the builder kit under
  `~/.pact/builder/`. It reads their skills, commands, agents and
  configuration, keeps the result in `~/.pact/builder.json`, and
  renders a page that carries those lists in plain text. The kit reads
  the person's own presets from `~/.pact/presets/`, a folder the
  install never writes, lists or deletes, and the page lists them under
  "Your presets" with their agent rows unticked; a clone's run reads none.
  With no `--out`, `build.mts --builder <file>` writes the page to
  `~/.pact/scriptorium.html`,
  through a temporary file renamed over the last page; it refuses a link or
  a folder at that path, and the install never touches the file. Only to write that
  page does it read the config's harnesses, agents, commands, tools and settings, the record's
  harness ids and the detect folders; the bootstrap's builder choice writes it before any
  install. With `--out`,
  such a page belongs outside any repo: `build.mts` refuses to write one
  inside this clone or any git work tree, the kit, `~/.pact`, the Claude home
  folder, any `.claude` or `.pact` folder, or over a file
  ([ADR 0171](../adr/0171-the-scriptorium-page-has-a-fixed-path.md),
  [ADR 0174](../adr/0174-the-scriptorium-page-shows-the-harnesses-and-lives-in-the-pact-folder.md)).
- **One agent's model in one harness,** an `agentModels` key on that harness's own
  entry, is written by hand. The page keeps it, shows it under that app in Agents, and
  clears only that key when told to. ([ADR 0237](../adr/0237-one-agents-panel-sets-every-model-and-effort.md))
- **The table alone.** `node builder/build.mts --overview <file>` writes the
  across-harnesses table, from the home configuration or the pact's default one,
  to a new page outside any repo. It holds no path, installs nothing and takes no
  other flag.
- **Review output.** To read what a configuration does before installing it,
  add `--review-folder <full path>`. Once every check for the run has passed, the
  script writes `rendered-rules.txt`, `rendered-work.txt` and `config.diff` (the change from the
  no-configuration render) there. The folder must be new or empty, and outside
  the `.claude` and `.pact` folders of your home and any folder named
  `.claude`. Without the option, a dry
  run changes nothing on disk.
- **Project install.** To make the pact stricter in one repo, add
  `--project-folder <full path>`. It reads the project's
  `.claude/pact-config.json`, which may only set values strictly tighter than
  your own, but for two things: a `qualities` list, which takes the place of
  the home list in that repo, and a `costLimits` list that goes with it.
  A quality row is a quality, a measure and a list of lenses, with an optional
  `enough` level and `enoughCosts` names; a cost row is a cost with optional
  `counted`, `limit` and `atLimit`; each field is one line, at most nine rows,
  compiled into tables under fixed text, and the cost fields refuse a bar, and the cost name a middle dot.
  `costLimits` needs `qualities`, an `enoughCosts` name must find a cost row
  in the same file, and `acceptedRisks` is no key. The dry run leads with a
  security-defaults line for them, and a note line when a project
  has its own qualities and no `costLimits`. It writes one rules file, `.claude/rules/pact-project.md`, with a
  record beside it. It installs nothing in your home folder and no
  agents into the project. It refuses a project with no configuration file, a
  project that is or holds your home folder, or is, holds or sits inside a
  Claude or pact folder, any link on its write path, and an existing rules file it has
  no record of writing. Like a home install it is a dry run first, and
  `--apply` needs the project rules file's full rendered hash, given as
  `--rendered-hash <hash>`. On a project install that hash binds the bytes
  installed, not the configuration files: a file changed after the dry run
  still installs if it renders the same bytes, which can never be looser
  than the configuration the dry run showed.
  - **How each harness gets it.** Claude Code loads the file by itself. A
    session in any other harness reads it because `~/.pact/work.md` sends it
    there, so a home install older than that line needs an update. Commit the
    file and its record, or a new worktree or a teammate's clone won't have
    them. Nobody has seen Codex or Antigravity follow the line yet. The
    install never touches the project's `AGENTS.md`
    ([ADR 0236](../adr/0236-one-project-settings-file-read-by-every-harness.md)).
  - **To remove it,** delete `.claude/rules/pact-project.md` and
    `.claude/rules/pact-project.record.json`. Every harness stops using the
    settings at its next session. The install deletes neither.

## Releases

[Install from a release](../install.md#install-from-a-release) is how a person
installs one, [release the pact](../releasing.md) is the owner's how-to, and
[ADR 0223](../adr/0223-releases-by-release-pr-and-a-launcher-published-once.md)
has the reasons.

- **Merging the release pull request is the release.** `release-please` keeps one
  open. The owner's approval of it is the sign-off, and its merge makes the tag
  and the GitHub release.
- **Whoever merges it checks** that the tag is there and names the merge
  commit, and tells the owner, or says that no release appeared
  ([when no release appears](../releasing.md#when-no-release-appears)).
- **`--main` is for testing.** `npx @mephistopheles4/the-pact@latest --main`
  installs main's newest commit without looking at its checks
  ([test the latest main](../install.md#test-the-latest-main)). A session that
  runs it first checks that CI's three jobs passed on that commit, as for any
  install.
- **A session never** runs `npm publish`, `git tag`, `gh release create`,
  `gh release edit` or a tag deletion, and never moves the version in `package.json` or
  `.release-please-manifest.json`; `pr-title` refuses that move.
- **The pull request title decides the version**
  ([how](../releasing.md#how-a-version-is-chosen)); write its shape as
  [the tracker doc](issue-tracker.md#linear) says.

## Rolling back

An older pact installs with that commit's own installer.

- **Before you check a commit out,** run the four checks in
  [install](../install.md#roll-back-to-an-older-version), with no checkout. If
  any fails, don't check the commit out, never run an installer from it: that
  waits for the owner. Check first, because an older commit's own
  `AGENTS.md` presents a PowerShell installer as the route, and nothing but
  these checks stands before one (the threat model's class The pact gets loosened).
- **To a commit that installs into `~/.claude`,** the owner first does that
  section's numbered steps: an empty install list applied, the record checked
  empty, then the configuration and hand copies moved back.
- **Then, at the current commit, take out what the older pact doesn't know,** as that section lists:
  keys it refuses, and the settings (the cleaner,
  `agent-identity`, the auto-compact window, both usage lines) to turn off and apply before the rollback. After
  those numbered steps, apply nothing more at the current commit. Stop and
  ask when `settings.json` still holds a hook that calls
  `.pact/hooks/run.mjs` or `.pact/hooks/compact-handoff.mjs` after the apply that
  turned the window and the usage lines off
  (the older installer's own warning about any `hooks` key is not that), or
  when a field check above fails.
- **Then check out** exactly that id and run only the installer check 2
  found, `gates/install.mjs` or, before `gates/`, `gate/install.mjs`, dry run first.
- **Backups:** the same section says what a rollback does to
  `.pact/backups`. In an older commit that installs into `~/.claude`,
  these paths are under `~/.claude/pact/`.
