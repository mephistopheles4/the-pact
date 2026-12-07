# Specs

This folder holds the repo's specs in force, one file each: `<NNNN>-<slug>.md`. `NNNN` is four digits, the highest in the folder plus one, from `0001`; `slug` is lower-case letters, digits and hyphens. Whether a spec is in force is decided by the owner's rule, [the issue tracker doc](../agents/issue-tracker.md#linear) ("A spec counts only"), not by this file. Every file here is public, so a spec holds nothing a public record may not: no secret, personal detail, open security reason, weakness in others' software that is not yet public, or tracker links or workspace/project IDs beyond a short `<KEY>-<n>` id.

To add a spec: write the file, put its line at the top of "All specs" (and delete `None yet.` there if it is the first), and change nothing else. A line is one of:

- `- [<stem>](<stem>.md) — <one-line summary>`, `<stem>` being the file name without `.md`;
- `- history: [#<n>](<issue URL>) — <one-line summary>`, for a spec still on an issue; it names no file.

## Read these first

None yet.

## All specs

- [0030-scriptorium-page-link](0030-scriptorium-page-link.md) — the Scriptorium's page joins grimoire's page link: unique control names, a **Send to your agent** button that sends the configuration as data, a draft kept in the tab, security settings only the owner's press changes, and `/pact:scriptorium` opening the page linked
- [0029-retire-cloud-setup](0029-retire-cloud-setup.md) — retire the cloud setup for now: `cloud-sessions/` and its 45 gate tests go, every rule about what a cloud session may do stays, ADR 0191 records the way back; supersedes the cloud-setup parts of earlier specs
- [0028-cleaner-settled-submodules](0028-cleaner-settled-submodules.md) — a delta on 0025: a worktree whose submodules are clean, with every commit on a remote, gets a yes tag, and remove passes git's --force once for it; anything else stays kept
- [0027-cleaner-archives-sessions](0027-cleaner-archives-sessions.md) — after the cleaner removes a worktree, it takes the background session whose own record names that folder off Claude Code's session list with `claude rm`, keeping its conversation, and offers the same for sessions whose worktree is already gone; any doubt leaves the session and names it back
- [0026-signet](0026-signet.md) — signet, an opt-in pact tool that runs Proton Pass's `pass-cli` as the agent's own identity and puts a secret into one command's environment, on a key store shared with `gh-app.mjs`
- [0025-cleaner-package-links](0025-cleaner-package-links.md) — the cleaner deletes links inside `node_modules` that it has walked to a place inside the worktree, then removes the worktree; any other link still keeps it; a refused git removal prints git's one line, escaped
- [0024-gh-app-unix-stores](0024-gh-app-unix-stores.md) — `gh-app.mjs` keeps the agent app's key in the macOS Keychain or a Linux Secret Service as well as Windows Credential Manager, with an opt-in key folder on Linux, a refusal where no store answers, and none in a cloud session
- [0023-project-setup-and-guard-audit](0023-project-setup-and-guard-audit.md) — `/pact:inscribe` sets a project up with short key files, offered once per project; `/pact:winnow` lists the guards that stop no attacker; a new guard names its attacker; a project may add sensitive labels
- [0022-sensitive-work-as-settings](0022-sensitive-work-as-settings.md) — save the sensitive labels and route as a `sensitive` key in `config.json`, filled into the one copy of the wording in `pact/rules.md`, with saved `sensitive` edits still rendering
- [0021-scriptorium-visual-guidance](0021-scriptorium-visual-guidance.md) — restructure Scriptorium (`builder/scriptorium.html`) with Everyday/Advanced grouping, dismissible 3-step orientation strip + chat callout, multi-workflow playbook switcher, plain-English run preview, and canvas visual hierarchy/legend with installed vs amber missing-skill badges
- [0020-multi-workflow-playbook](0020-multi-workflow-playbook.md) — replace the single inline workflow table with a compact routing index in `pact/rules.md`, shipped playbooks under `pact/workflows/` (`software-delivery.md` and `social-media-post.md`), multi-workflow `playbooks` builder schema with backwards compatibility, and updated `/pact:help` and docs
- [0019-narrow-sensitive-route](0019-narrow-sensitive-route.md) — restrict the sensitive route to `auth`, `crypto`, and `data migrations` narrowly defined, remove session self-widening and lens route-raising, make high security stage reopens an owner offer, and refine `never auto`
- [0018-move-payload-to-pact](0018-move-payload-to-pact.md) — move the neutral multi-harness payload out of `claude/` into `pact/` across installer, builder, `cloud-sessions/`, `evals/`, CI, `docs/toc.mjs`, docs, and tests with clean `.pact/builder/` upgrade and rollback handling
- [0017-athanor-guard-multi-harness](0017-athanor-guard-multi-harness.md) — repo-local `athanor-guard` wiring across `.agents/hooks.json` (Antigravity) and `.claude/settings.json` (Claude Code) sharing `.claude/hooks/athanor-guard.mjs`, with Codex `.codex/hooks.json` discovery documented
- [0016-reader-lens-humanizer-and-stale-comments](0016-reader-lens-humanizer-and-stale-comments.md) — refine `reader-lens` (`tell 1`–`tell 12`) for `humanizer` AI prose tells and fast-staling AI comments with explicit **Keep** false-positive guards, backed by two `evals/` cases, ADR 0044 amendment, and gate test checks
- [0015-pact-commands-help-and-live-visibility](0015-pact-commands-help-and-live-visibility.md) — prefixed pact commands (`/pact:<name>` in Claude Code, `pact-<name>` in skill harnesses), default-on orientation and comprehension commands (`help`, `decipher`, `trace`, `banish`, `chronicle`) with `make-it-so` opt-in, and a compact live status line rule keeping checkpoints non-blocking
- [0014-easy-asks](0014-easy-asks.md) — a closed list of two easy asks in the rules file, adding an opt-in tool that sends and holds nothing to the config and a Scriptorium rebuild with the installed kit, taken as checkpoints no one holds, a lead in Auto mode included; the install's apply stays the owner's
- [0012-app-wherever-installed](0012-app-wherever-installed.md) — a delta on 0010: the agent app mints for any repo an installation covers, found through GitHub's API, falls back to the owner's own credentials where none does, keeps the owner's global git writes, and the guard routes every github.com write through it
- [0011-coverage-hint](0011-coverage-hint.md) — an opt-in `coverage` tool: for each security finding, a decision model (local Clef by default, or Jev by the user's per-project choice) answers small questions per threat-model entry, and the round comment shows "likely covered", "unsure" or "no entry found" as a hint no rule acts on; with a delta on 0002 for full Clef
- [0010-agent-identity-guard](0010-agent-identity-guard.md) — cross-harness agent identity guard across Claude Code, Codex and Antigravity under agent-identity, with Antigravity overwrite + ask, plain-text repo-owner scoping, rendered startup guidance and --provider doc fixes
- [0009-beta-tags](0009-beta-tags.md) — a delta on 0007 S10: each green push to `main` tags a beta, `v1.<n>.0-beta.<k>`, and the legacy `-rc` tags are still read
- [0008-per-harness-models-and-efforts](0008-per-harness-models-and-efforts.md) — a delta on 0007: per-harness agent models and tier efforts in a harness description, rendered by the install and set in Scriptorium, with one page of the setup across harnesses
- [0007-harness-agnostic-pact](0007-harness-agnostic-pact.md) — the pact in a neutral home, `~/.pact`, rendered by one installer into Claude Code, Codex, Antigravity and a person's own harness, with one shared guard and tagged releases through `npx`
- [0006-claude-workflows-wif](0006-claude-workflows-wif.md) — the Claude GitHub workflows, authenticated through Workload Identity Federation, under an exact allow-list of their own
- [0005-clef-everywhere](0005-clef-everywhere.md) — Clef on Linux end to end without setpriv, on arm64 Linux and Windows and on Intel Macs, with a doc for anyone
- [0004-portable-toc](0004-portable-toc.md) — a portable table-of-contents script and its per-repo config, which grimoire, stacks and athanor adopt by choice
- [0003-clef-macos](0003-clef-macos.md) — Clef on macOS arm64 with Metal, a keeper process and a keyed orphan sweep standing in for pdeathsig and /proc
- [0002-clef-runner](0002-clef-runner.md) — a pinned llama-server runner for Clef, as an opt-in pact tool, fetched by setup and run behind a loopback supervisor
- [0001-athanor-pact-tool](0001-athanor-pact-tool.md) — athanor as an opt-in pact tool, installed from npm at a pinned version, with one shared guard hook
