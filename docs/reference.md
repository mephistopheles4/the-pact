# Reference

What is in this repo, where each part installs, and what never goes in. For
what the pact is and why, read the [README](../README.md); to install it,
follow [install.md](install.md).

<!-- toc -->

- [What's here](#whats-here)
- [Pact commands](#pact-commands)
- [Pact tools](#pact-tools)
- [The moves and Anthropic's playbook](#the-moves-and-anthropics-playbook)
- [Repos that vendor `docs/toc.mjs`](#repos-that-vendor-docstocmjs)
- [What never goes in here](#what-never-goes-in-here)

<!-- /toc -->

## What's here

| Path | What it is | Installs to |
|---|---|---|
| `pact/rules.md` | My global instructions for Claude Code | `~/.claude/CLAUDE.md` |
| `pact/review.md` | The review procedure: how to give lenses their input, cross their reports by its template, post them and log each finding's fate. It also holds the record's rules, and the poster's when the poster is on. The rules file tells a session to read it before it runs a lens or posts | `~/.pact/review.md` |
| `pact/review-diagrams.md` | The review diagrams' block, pin colours and no-diagram rule; review.md points to it | `~/.pact/review-diagrams.md` |
| `pact/agents/` | **The unsealed agents:** the security pair: `adversarial-lens`, which lists the attack paths through a change, and `data-lens`, which finds where its data can leak; the QA pair: `behaviour-lens`, which runs the change, and `integrity-lens`, which reads its tests; the spec pair: `executability-lens`, which drafts the first ticket from the spec, and `unstated-lens`, which looks for needs nobody wrote down; the standards pair: `conventions-lens`, which checks a diff against the repo's written rules, and `reader-lens`, which checks the owner can act on its text. Each runs on the planning model by default, Opus in Claude Code. And `scout`, the one search helper, on the light model, Haiku there, at low effort. A configuration may set any agent's model and effort, to a role or to any model by name. Builds run in a main session the owner watches, not in agents | `~/.claude/agents/` |
| `pact/commands/` | The pact commands, each one file installed under the `pact` namespace (see "Pact commands" below) | Claude Code `~/.claude/commands/pact/<name>.md` (`/pact:<name>`); Codex & Antigravity via `~/.pact/skills/pact-<name>/`; `help`, `scriptorium`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle`, `inscribe`, `winnow` install by default (all but `scriptorium` disableable via `commandsOff`); `make-it-so` is opt-in via `commands` |
| `pact/workflows/` | Multi-workflow playbooks (`software-delivery.md` default coding playbook, `social-media-post.md` and `website.md`); `pact/rules.md` holds a compact routing index pointing to them | `~/.pact/workflows/<id>.md` |
| `pact/references/` | Lens references: files a lens reads only when its condition fits, each an outside standard or failures that happened here with their tickets. Today `tests.md`, the test reliability lessons, which `integrity-lens` lists and the Build stage's test-first step points to. A lens file names the references it may read under `References`; a project adds its own in its Review rules section; the session copies both into the lens's inputs ([Running a lens](../pact/review.md#running-a-lens)) | `~/.pact/references/<topic>.md` |
| `pact/tools/` | The pact tools, each one file the owner turns on by name (see "Pact tools" below). Today `poster.mjs`, the poster: posts free text to GitHub from one strict JSON post that carries the owner's quote and the session's read-back, or edits what a session posted, through one fixed call per surface, and reads back what landed; and `cleaner.mjs`, the cleaner: removes leftover worktrees and their local branches with fixed git commands; and `clef.mjs`, the decision model's runner; and `coverage.mjs`, the advisory coverage hint; and `signet.mjs`, which runs the password manager's CLI (Proton Pass's `pass-cli` or 1Password's `op`) as each provider's agent identity and puts a secret into one command's environment by reference; and `linear-app.mjs`, which mints each provider's Linear app token through signet and serves it to that provider's Linear connector; and `keystore.mjs`, the key store `signet.mjs` and `linear-app.mjs` share; and `args.mjs`, the command-line reader the poster, the cleaner, coverage, signet and linear-app share | `~/.pact/tools/<name>.mjs`, only when the configuration's `tools` list names it; `keystore.mjs` and `args.mjs`, while any tool that loads it is |
| `pact/hooks/` | The pact's hook scripts. `compact-handoff.mjs` keeps a session's hand-off across auto-compaction. `usage-pause.mjs` reads the 5-hour and weekly quota from Claude Code's and Antigravity's status line and from Codex's session transcript into `~/.pact/usage/`, and tells a session once per window when it passes a `usage-pause` line. In Claude Code, two hook entries call it and `statusLine` is its snapshot command, wrapping a status line command of yours; in Codex and Antigravity, `pact-usage` entries in their hooks files call it ([the usage hook](install.md#the-usage-hook)). Each follows its own switch: `compact-handoff.mjs` installs while `auto-compact-window` is on, `usage-pause.mjs` while either usage line is set (`usage-pause`, on at 75 by default, or `usage-pause-session`) and a harness is in | `~/.pact/hooks/compact-handoff.mjs`, `~/.pact/hooks/usage-pause.mjs` |
| `pact/guard/` | The shared guard (`guard.mjs`), `rules.json`, and per-harness wrappers (`claude.mjs` with Windows launcher `claude.cmd`, `codex.mjs`, `antigravity.mjs`) run before a shell command (Antigravity also before typed input), checking cleaner and signet rules in Codex and Antigravity, and with `agent-identity` on the identity rows and the identity state the install wrote across all three harnesses, and in Claude Code refusing a lens call that names a model ([the guard](install.md#the-guard-across-harnesses)) | `~/.pact/guard/`, while a harness takes it and a switch (`cleaner`, `signet` or `agent-identity`) is on |
| `pact/deps/` | The npm packages the pact's gate, tools and hooks import (today `yaml`, for seam A): `package.json` with exact versions, `package-lock.json` pinning each by sha512, and `audit-ignore.json`, the audit gate's exceptions. The install runs Node's own `npm ci` with no script and no bin link, from npm's cache unless the dry run has `--fetch` ([the pact's packages](install.md#the-pacts-packages)); code finds them with `createRequire` rooted at this `package.json`. The root `package.json` stays without dependencies, which a test holds, because `npx` installs a package's dependencies without its lockfile and with scripts on | `~/.pact/deps/package.json`, `package-lock.json` and `node_modules/`; `audit-ignore.json` is never installed |
| `pact/settings.overlay.json` | The portable settings keys only, merged into the existing file, never replacing it. Its `hooks` block is the pact's own, merged by key so your hooks stay | `~/.claude/settings.json` |
| `harnesses/known.json` | The harnesses the pact knows, `claude`, `codex` and `antigravity`: where each keeps its rules, agents, skills, commands and hooks, and its models. The install renders each one's own rules, agents, commands and skills (`gate/harness-render.mjs`): rules and agents for all three, and the others' skills into `~/.pact/skills/`, linked into Codex's skills folder and copied into Antigravity's | In the builder kit under `~/.pact/builder/`; the install reads the clone's copy |
| `harnesses/verified.json` | When each harness's capabilities were last verified. For each harness in `known.json`, and each capability `gate/harnesses.mjs` knows, whether that harness has it or not, it gives the `date`, the harness `version`, `how` it was checked (`docs`, `probe` or `source`) and the `evidence`, a repo path to the log or research note. Nothing reads it but a person: a claim with an old date is one to check again before relying on it | Never installed |
| `familiars/` | Empty: each agent's file in `pact/agents/` is its own record. No agent here is sealed | Never installed |
| `gate/` | The install gate: the pact's own check (seam A), the renderer and the install. It checks install mechanics only; the pact is vetted like any skill. It also holds the tracker author checker, `tracker-authors.mjs`, which reads who wrote what on this repo's tracker through REST where GraphQL is refused; the install stages it with the gate and never runs it | Only the builder kit's gate files |
| `bin/pact.mjs`, `package.json` | The release bootstrap `npx` runs: it clones the highest release tag and runs that clone's dry run ([install from a release](install.md#install-from-a-release)). `.github/workflows/release.yml` makes the tags | The clone, under `~/.pact/source/` |
| `examples/pact-config/` | An example user configuration: the values a person may set, such as the usage pause line. Copy it to `~/.pact/config.json` to use it; the installer reads that file and never writes it | Never installed |
| `builder/` | The config builder: a page you open from disk to build a configuration without writing JSON. It edits the moves, the tiers, sensitive work, the workflow playbooks (compact routing table and per-playbook canvas) with your skills and commands on their stages, the lens roster, the qualities, the cost limits, the agents' settings and files, the pact commands (`commands` and `commandsOff`) and tools, and each harness's place in the install list and models, with what each receives. Its "The pact" dialog shows, read-only, the rules file, `review.md`, the commands and the settings keys. It starts from Level 3 · Full, and `presets/` holds six presets, builder files you take part by part. `default-config/` is the pact's default configuration, Level 3 · Full as the page saves it, written by `default-config.mjs` from `presets/level-3-full.json`: a home install with no `~/.pact/config.json` renders it, and one whose `config.json` holds `"base": "default"` takes from it each section the file leaves alone. The page saves that way: `base`, and only the sections that differ from the default, in `config.json` and in `builder.json`, keeping the folder's previous `config.json` and `builder.json` as `.bak`. A builder file and a configuration may carry a `skills` list: skill folders in pinned repos, which nothing fetches while the cloud setup is retired (ADR 0191). Writing `~/.pact/scriptorium.html`, the builder also reads your harnesses there ([ADR 0174](adr/0174-the-scriptorium-page-shows-the-harnesses-and-lives-in-the-pact-folder.md)); `--overview <file>` tabulates them. The page itself fetches nothing, and the installer checks what it saves like any other file. `scriptorium.html` is the shipped page, built from `examples/pact-config/builder.json`; its own script is `scriptorium.mjs`, which the type check reads and `build.mjs` puts into the page, so edit the script there. For a builder of your own, type `/pact:scriptorium` (`pact-scriptorium`) in any session: it writes a builder file from your own workflow and renders your page with the installed kit's `build.mjs`, which also lists your presets from `~/.pact/presets/` | The kit `build.mjs` reads, with `/pact:scriptorium`: `~/.pact/builder/` |
| `.claude/` | This repo's own Claude Code settings: `settings.json` runs `hooks/athanor-guard.mjs` before every Bash and PowerShell call, which refuses a host `fast`, `full` or `changed` run of the gate's tests, or a direct `node --test` over them, while athanor works, short of `--host-fallback=<reason>` on `fast`, `full` or `node --test`. It holds only `hooks`; every other `settings.json` stays ignored | Never installed |
| `.agents/` | This repo's own Antigravity workspace hooks: `hooks.json` runs `.claude/hooks/athanor-guard.mjs` before every `run_command`, `manage_task` `send_input`, and `send_command_input` call, holding only `athanor-guard` -> `PreToolUse`; `.agents/` holds only `hooks.json` and every other `hooks.json` or `hooks.local.json` stays ignored | Never installed |
| `.github/workflows/clef-pins.yml` | A weekly report for `clef`: it asks GitHub, with no token, for llama.cpp's newest `b<number>` build, and lists it in the job summary when it is newer than the pin. It fails only when the lookup does. | Never installed |
| `athanor.json` | The repo's [athanor](https://github.com/mephistopheles4/athanor) configuration: the Linux run's image, and `full`, `fast` and `changed` (with `origin/main` carried as its base) as its commands, for a local, offline run of the gate's tests | Never installed |
| `.markdownlint-cli2.jsonc`, `mdlint/` | The Markdown lint: markdownlint-cli2 with every default rule off and ten measured rules on, each with its count and reason in the config. `check.mjs` lints a canary first, refuses a config other than the one it pins, and never fixes a file ([how to run it](agents/gate-tests.md#the-markdown-lint)). Its npm packages are pinned in a folder of their own, fetched in CI after the suite | Never installed |
| `eslint/` | The test-hygiene lint: ESLint's restricted-syntax rules over `gate/tests/` (no timer, stopwatch, short timeout or shipped code read as text). `check.mjs` lints a canary first and never fixes a file ([how to run it](agents/gate-tests.md#the-test-hygiene-lint)). Its npm packages are pinned in a folder of their own, fetched in CI after the suite | Never installed |
| `tsconfig.json`, `typecheck/` | The type check: TypeScript reads the scripts as they are, Scriptorium's page script in a project of its own (`tsconfig.page.json`) with the browser's types, and `check.mjs` compares its complaints with `baseline.json`, which is empty, so any complaint fails ([how to run it](agents/gate-tests.md#the-type-check)). Its npm packages are pinned in a folder of their own, as the pact's are in `pact/deps`; the root `package.json` stays without dependencies because `npx` installs a package's dependencies without its lockfile | Never installed |
| `site/` | The pact's website: Astro pages with npm packages of their own, and Vellum copied in. [Its README](../site/README.md) says how to build it. The type check leaves this folder out | Never installed |
| `evals/` | The eval generator, a tool the owner runs on request: `gen.mjs` writes each case in `cases/` with the pact's rules text, and any files its `with.txt` names, as the appended system prompt and without, prints the `claude plugin eval` commands, and `check`s a first run; its README gives the limits | Never installed |
| `docs/threat-entries.json` | This repo's entries for the [coverage hint](coverage.md): the threat model's accepted classes and out-of-scope text, with the class on text steering a session split by source and the scope paragraph by sentence group. A gate test holds it to `docs/threat-model.md` | Never installed |
| `docs/rule-reasons.md` | Why each rule is in the rules file: one row per rule, naming the gap no other guardrail covers. | Never installed |
| `docs/img/` | The README's figures, and `build.mjs`, which renders them from their sources in `docs/img/src/` | Never installed |

## Pact commands

A pact command is an explicit command (`disable-model-invocation: true` in Claude Code and Antigravity, `allow_implicit_invocation: false` in Codex) meant to be invoked by the owner: `/pact:<name>` on Claude Code (`~/.claude/commands/pact/<name>.md`) and `pact-<name>` on Codex and Antigravity (`~/.pact/skills/pact-<name>/SKILL.md`), where a command is a skill folder and a Windows folder name can't hold `:`. Text sent in as a prompt can still start one, as with any command; Claude Code's own handling of such text is the guard (threat model, Text steers a session).

Ten commands install by default (`help`, `scriptorium`, `scry`, `finis`, `decipher`, `trace`, `banish`, `chronicle`, `inscribe`, `winnow`); any default except `scriptorium` can be disabled by listing its stem in `commandsOff` in `~/.pact/config.json`. `make-it-so` is opt-in only via the `commands` list.

| Command | Default | What it stands for |
| --- | --- | --- |
| `/pact:help` (`pact-help`) | on | Orientation: enabled pact commands, active workflows, Scriptorium & config paths, missing workflow skills, how to ask chat to edit or create workflows, and which of the six setup items this project has. |
| `/pact:scriptorium` (`pact-scriptorium`) | on (locked) | "Build my Scriptorium page": writes the builder file from your own skills, commands, agents and configuration, checks it, and renders your page with the installed kit. |
| `/pact:scry` (`pact-scry`) | on | "What needs me right now?": numbered items under **Waiting on you** (question and pick), followed by **Only you can do** and a one-line **There's also…** summary. You reply by number; "Yes, 1 to N" takes every pick. |
| `/pact:finis` (`pact-finis`) | on | "We're done, archive this session": checks for anything outstanding, says what it is if there is, and archives the session if there isn't. |
| `/pact:decipher` (`pact-decipher`) | on | "Explain that in plain language": restates the previous technical explanation, decision, or diff without jargon. |
| `/pact:trace` (`pact-trace`) | on | "Why is it like this?": read-only explanation of why code, rules, or decisions exist, what alternatives were weighed, and what breaks if changed. |
| `/pact:banish` (`pact-banish`) | on | "Strip AI slop": cleans redundant comments, unnecessary boilerplate, and prose tells in the uncommitted diff, or in files or a diff named after the command, while keeping safety/boundary checks intact. |
| `/pact:chronicle` (`pact-chronicle`) | on | "Catch me up": concise status summary of active workflow, stage, tier, checkpoints taken, key changes, and next step. |
| `/pact:inscribe` (`pact-inscribe`) | on | Project setup: asks a few questions, each of which you can skip, and writes the project's key files (what matters most, threat model, the project's words, where work is recorded, checks, sensitive work) after showing them. It adds to a file you have and never rewords it, commits nothing, and notes in `~/.pact/projects.txt` that setup ran. The rules offer it once in a project with no threat model and no "Business drivers", unless `setup-offer` is `false`. |
| `/pact:winnow` (`pact-winnow`) | on | Security audit: sorts the project's guards, or those under a path named after the command, into ones to consider cutting, ones to keep and checks that catch mistakes, by asking which attacker in the threat model each one stops. With no threat model it stops and names `/pact:inscribe`. It changes, files and posts nothing. |
| `/pact:make-it-so` (`pact-make-it-so`) | opt-in | "Accept all recommendations": carries out every recommendation in its last message, except a `/pact:scry` item already answered; after a `/pact:scry` answer it is "Yes, 1 to N". |

`inscribe`'s description keeps the word "setup" and `winnow`'s the word "audit", so typing `/setup` or `/audit` in Claude Code lists them. Codex and Antigravity match names only.

## Pact tools

A pact tool is a script the pact installs for sessions to run. Each is off
unless its name is in the `tools` list of `~/.pact/config.json`; no preset or shared builder file turns one on, and a project
configuration may not hold the list. A tool that is on gets a `WARN` line in
the dry run, and may add its own rule to the rules file, which is rendered
only while the tool is on.

| Tool | What it does |
| --- | --- |
| `poster` | Posts free text to GitHub as the owner's `gh` account from one strict JSON post (the owner's quote, the session's read-back, a signer, a title), or edits what a session posted there, through one fixed call per surface, and reads back what landed. Its scan for a live environment secret's value and hidden text catches accidents, not a guarantee; for a secret it is the only check, and it refuses no token shape, email address or path. On, it installs to `~/.pact/tools/poster.mjs`, and the rules file tells a session to post through it, and `review.md` says how: from a scratch folder, on a repo the `gh` login owns. Its surfaces, post fields, exit codes and rule ids, and what its scans cover and don't, are in [poster.md](poster.md); as an app, [poster-app.md](poster-app.md). |
| `cleaner` | Removes leftover worktrees under `.claude/worktrees/` and their local branches, and `worktree-*` branches left with no worktree, with its own fixed git commands: `show` names back each one with what it holds and a tag, and `remove --yes` takes only the tags whose facts haven't changed. It keeps a worktree in use, or holding commits found nowhere else on a detached head; commits found nowhere else on a branch are a soft risk. It forces only on a fresh `remove --override <folder>=<tag>` pair, which `show` prints for a soft risk beside a warning and an undo line. On, it installs to `~/.pact/tools/cleaner.mjs`, the rules file in Claude Code, Codex and Antigravity tells a session to remove worktrees only through it, each removal being a checkpoint, and the install adds sixteen deny rules on raw git worktree and branch removal commands and two ask rules on `remove --override` to Claude Code's `settings.json` and to the cross-harness guard hook for Codex and Antigravity, a speed bump, not a gate. Usage, keeps and exit codes are in [cleaner.md](cleaner.md). |
| `clef` | Runs Clef, the local decision model, with no Ollama, from one pinned llama.cpp server build and one of two pinned models, each checked by size and sha256. `setup` fetches only with `--yes`; `verify` re-hashes; `ensure` starts a supervisor on `127.0.0.1` and prints `{"url","state"}`, never a token. The supervisor ends after 30 idle minutes, or when its script changes or goes. Only the script installs, with nothing added to the rules file; downloads land in `~/.claude/pact-clef/`, which no install touches. See [clef.md](clef.md). |
| `coverage` | Prints an advisory hint on a security finding: whether the project's threat model already covers it, as a decision model reads the two. It rules nothing. It asks a local Clef by default, which sends nothing off the machine; with `"decision-model": "jev"` it sends the findings of the repos listed in `~/.pact/coverage.json` to TypeSafe. Only the script installs, with nothing added to the rules file; its log lands in `~/.claude/pact-coverage/`, which no install touches. See [coverage.md](coverage.md). |
| `signet` | Runs a password manager's CLI as each provider's agent identity, never the owner's login. A provider is a harness's name or one the owner picks, and each uses the manager it was set up with: Proton Pass (through `pass-cli`) or 1Password (through `op`, with a service account per provider). `setup --manager` picks it; the `password-manager` setting is setup's default (`proton-pass` unless set), is the machine's, and a project may not set it. `run` puts the secrets a command names, as references in the provider's manager's scheme (`pass://` or `op://`), into that one command's environment, masked in its output; `list` prints vault and item names; `status` and `forget` print no value. The owner runs `setup` in their own terminal; it pins the program by path and SHA-256 and keeps each token in the platform's secret store, through `keystore.mjs`. Each use needs a reason, logged in `uses.jsonl`; Proton Pass also gets it, with the items it used. With it on, the guard and Claude Code's deny rules stop direct `pass-cli` and `op` use. [signet.md](signet.md) |
| `linear-app` | Lets each provider's sessions write to Linear as that provider's own Linear app. `mint` reads the app's client id and secret from the provider's password manager, the one signet set it up with, through signet's `run`, by reference, asks Linear's client-credentials grant for the four fixed scopes, checks the scopes and a lifetime of at least 29 days, keeps the token in the platform's secret store through `keystore.mjs`, and revokes the token it replaced. `header` is Claude Code's header helper for the Linear connector: its one line is the header, and it starts a new mint when the token has 3 days or less left. `bridge` is Codex's and Antigravity's Linear connector: it relays JSON-RPC lines to Linear's MCP server with the token, read in-process. `setup` writes each harness's server entry (through `claude mcp`, `codex mcp`, or Antigravity's `mcp_config.json`) and never replaces one that isn't linear-app's without `--replace`; `forget` removes only linear-app's own. `guide` shows, for each provider, what is done and the next step: the Linear app's settings, the item and field names in that manager, and the setup command with the references it found through signet's `list`; it runs no setup itself. `guide`, `status` and `forget` print no value. It needs `signet` on. A session may run any of its modes, since access is controlled in Linear; the help asks it to run `setup`, `mint` and `forget` only on the owner's word. [linear-app.md](linear-app.md) |

**The key store and the argument reader are modules, not tools.** `pact/tools/keystore.mjs` and `pact/tools/args.mjs` have no command and do nothing when imported, and the `tools` list never names them. `args.mjs` reads a command line through `node:util` `parseArgs`; the test runner loads it from the repo too.

- **Who gets them:** `PACT_MODULES`, in `gate/install-core.mjs` and again in `gate/shared.mjs`, names the tools that load each. The install copies and removes it with them. A new tool needs a row there and in `NAMESPACES`.
- **Namespaces:** a tool can name only targets under `the-pact/<its namespace>/`; any other refuses `store`. The one exception is deleting `pass-cli`'s own session key, by its exact name, on Windows.
- **A backend** offers `read`, `write` and `delete`. `read` answers "nothing stored" only when the store says so, and any other failure refuses. Windows Credential Manager and a Secret Service go through `@napi-rs/keyring`, loaded through `deps-load.mjs` only when a call reaches one; an error it throws refuses `store`, and its message is never shown. The macOS Keychain goes through `/usr/bin/security`, since an item trusts the program that wrote it and node changes with each upgrade. A secret goes through the package's calls, or a program's standard input or output, never an argument, and nothing the store's program prints is shown. Keychain writes are read back, since `security -i` exits 0 whatever its command did.
- **Two names on a Secret Service:** each item keeps the attributes the pact gave it before and gains the package's own (service `the-pact/<namespace>`, account the target). The old name decides: a read copies it to the new name and reads that back, refusing `store-migrate` and leaving the old item when the copy fails; a write goes to both; only `delete` removes an old-name item. A build without the package still reads every current value.

## The moves and Anthropic's playbook

Anthropic published a six-stage playbook of its own, [*The AI-Native SDLC
playbook*](https://claude.com/blog/the-ai-native-sdlc-playbook). The pact's
four moves are the owner's practices, taken up as the work needs them, not
once in order. The table lines each move up with the stages where it does
most of its work:

| Move | Anthropic stage | What the pact does |
|---|---|---|
| Sense the work | Plan | Size and risk the work; propose a tier with a line of why, and for sensitive work the sensitive route with its why; a search for existing solutions, then an experiment, for an unknown target; one line, from either side, before it starts when the work looks risky or a request looks misread |
| Think before doing | Plan, Design | Get the intent clear enough to defend, with rules, numbers and latest words serving it; mitigate a risky route within the qualities and cost limits; a quick prototype while the intent is still forming; the spec pair, `executability-lens` and `unstated-lens`, offered on a spec, standard and up |
| Checkpoint the seams | Build, Test | Costly work gets a checkpoint, the agent's own logged pick, with more care the harder it is to undo; an approved spec or ticket is built test-first, straight away |
| Stay the owner | Test, Deploy | The QA pair, `behaviour-lens` and `integrity-lens`, offered at every build; the security pair, `adversarial-lens` and `data-lens`, with the sensitive route, and offered once more at Test on a list match when the route wasn't taken; the standards pair offered, standard and up; at most two pairs a review round; the human decides |

Software Delivery (`~/.pact/workflows/software-delivery.md`) runs the same six stages, Plan to Maintain, routed from the compact Workflow index in the rules file; Social Media Post (`~/.pact/workflows/social-media-post.md`) and Website (`~/.pact/workflows/website.md`) install beside it.

**Built on:**

- **[Matt Pocock's skills](https://github.com/mattpocock/skills)** are one set
  you can put on the workflow's stages: triage, grilling, specs, prototypes,
  tickets, test-driven development and deep modules. The pact describes
  practices, not skills, and a person puts their own tools on the stages
  through configuration. The set ships as the builder preset
  `builder/presets/level-3-matt-pocock.json`, and by hand as
  `examples/pact-config/blocks/workflow-matt-pocock-skills.md` with
  `examples/pact-config/config-matt-pocock-skills.json`.
- **John Ousterhout's *A Philosophy of Software Design*,** the source of the
  deep-module idea those skills apply.

## Repos that vendor `docs/toc.mjs`

`planned`: no copy yet. A one-line PR here marks a row `adopted` after its PR merges.

| Repo | Script | State |
|---|---|---|
| athanor | `scripts/toc.mjs` | `adopted` |
| grimoire | `scripts/toc.mjs` | `adopted` |
| stacks | `scripts/toc.mjs` | `adopted` |

**To adopt it,** a repo:

1. Copies `docs/toc.mjs` unchanged into its script folder, which sits directly under the repo root, and adds `// Source: the-pact <commit>` as line 2.
2. Copies `pact/deps/package.json` and `pact/deps/package-lock.json` into its own `pact/deps/`. The script loads `mdast-util-from-markdown`, `mdast-util-to-string`, `github-slugger`, `mdast-util-frontmatter` and `micromark-extension-frontmatter` from `pact/deps` at the repo root. A YAML front matter block at the top of a doc is skipped, as GitHub does. Runs `npm ci --prefix pact/deps --ignore-scripts` before the script, locally and in CI. Without the packages the script exits 2 with a `REFUSED toc/deps` line and its `NEXT:` line.
3. Puts `toc.config.json` beside it. Both keys are optional, and one you set replaces its default whole:
   - `maxUncoveredLines`: the length past which a doc gets a table, 100 by default.
   - `exclude`: repo-relative paths. One ending in `/` is a folder, one starting `**/` is that file name in any folder, and any other is one file. List here what sessions load whole (`**/CLAUDE.md`, `**/AGENTS.md`, `**/SKILL.md`, agents, commands) and `**/README.md`, so they get no table.
4. Adds the script, never the docs, to its lint and format ignore files.
5. Runs `node <folder>/toc.mjs --check` in its CI.

**To update,** copy the file and the two `pact/deps/` files again, and change the Source line.

**Exit codes:** 1 when `--check` finds a table off, or when a run meets a table's opening marker with no closing one. 2, with nothing written, when the packages won't load, on a bad config, a copy with no config, or a folder outside a git work tree.

In this repo, CI's `gate` job runs `--check` and fails on a stale or missing table. Run `node docs/toc.mjs` after a heading change; `--check` lists what is off.

## What never goes in here

- **Credentials of any kind.** `~/.claude/settings.json` holds API keys in its `env` block, so it is never copied. Only the overlay is.
- **`~/.claude.json`, MCP server definitions, history, sessions, project memory and keybindings.**
- **Anything from an employer or a client.**
