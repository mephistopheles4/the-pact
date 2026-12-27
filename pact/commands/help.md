---
description: The owner's "what can the pact do and where does everything live?", meant to be typed by the owner.
disable-model-invocation: true
---

# help (`/pact:help` / `pact-help`)

Give a short, plain-language guide to the pact setup on this machine. Change no
files, and read no file contents from skills, plugins, or credential/app
configurations. Cover these six sections:

1. **Commands.** List only the pact commands currently installed for this harness
   (noting any default command turned off via `commandsOff` in `~/.pact/config.json`,
   and whether opt-in `make-it-so` is currently enabled or off), grouped by
   what they do:
   - *Orientation & catch-up:* `help` (`/pact:help` / `pact-help`), `scriptorium` (`/pact:scriptorium` / `pact-scriptorium`), `chronicle` (`/pact:chronicle` / `pact-chronicle`), `scry` (`/pact:scry` / `pact-scry`).
   - *Understanding & cleanup:* `decipher` (`/pact:decipher` / `pact-decipher`), `trace` (`/pact:trace` / `pact-trace`), `banish` (`/pact:banish` / `pact-banish`).
   - *Project setup & audit:* `inscribe` (setup) (`/pact:inscribe` / `pact-inscribe`), `winnow` (audit) (`/pact:winnow` / `pact-winnow`).
   - *Maintain:* `augur` (`/pact:augur` / `pact-augur`): repeated mistake classes, each with the level that would prevent it, and comments and limits that are stale or give no reason. A session also runs it when a run is due.
   - *Wrap-up & opt-in:* `finis` (`/pact:finis` / `pact-finis`), and `make-it-so` (`/pact:make-it-so` / `pact-make-it-so` — off unless enabled in `commands`).
2. **Workflows.** List every playbook in the routing table in the loaded rules
   file (name, when to use, and path under `~/.pact/workflows/<id>.md`), and
   state clearly: *"Ask me to change a workflow or create one, and your Scriptorium
   page opens first, so we can talk about it with the page in front of you."* An edit
   asked for that way goes through `/pact:scriptorium`, which writes `~/.pact/builder.json`.
   To write one by hand instead, write `~/.pact/blocks/workflow-<id>.md`
   with the matching `{ "id": "<id>", "file": "workflow-<id>.md" }` entry under
   `workflows` in `~/.pact/config.json` (or legacy `~/.pact/blocks/workflow.md` /
   `~/.pact/builder.json` `playbooks` via Scriptorium — preserve the existing
   `~/.pact/config.json` baseline, or copy `builder/default-config/` first if none
   exists, and never edit live installed rules or `~/.pact/workflows/` files directly), preserve `adversarial-lens` and
   `data-lens` offers unless you decline them at a flagged checkpoint, and
   take effect only after an install's dry run and apply. A new playbook opens
   with the line that sends a session to `~/.pact/work.md`, copied from a shipped
   one.
   A new workflow also needs its row in the Workflow table, or no session finds
   it: copy the whole table from the loaded rules file into
   `~/.pact/blocks/workflow.md`, add the row, and add
   `{ "mark": "workflow", "op": "replace", "file": "workflow.md" }` to `edits`
   in `~/.pact/config.json`.
3. **Scriptorium.** Say that asking, in the owner's own words, to see or change
   the setup opens the page first, and that typing `/pact:scriptorium` (`pact-scriptorium`)
   does the same, then lists their skills, commands and agents and gets the page ready
   to edit. The page is at `~/.pact/scriptorium.html`.
4. **Where things live.** List `~/.pact/config.json`, `~/.pact/blocks/`,
   `~/.pact/workflows/`, `~/.pact/presets/`, `~/.pact/work.md`, `~/.pact/review.md`, `~/.pact/posting.md`, `~/.pact/tree-check.md`, `~/.pact/install.json`,
   `~/.pact/backups/`, and the active harness's rules, commands, and skills
   folders.
5. **Missing skills (advisory).** Check whether skills named in the active
   workflow routing index or `~/.pact/workflows/*.md` playbooks (treating
   entries under `Optional skill packs` as optional) exist in this
   harness's skills or plugins folders by **folder or
   entry existence only** (do not open or read `SKILL.md` contents, settings, or
   `~/.pact/` app/credential files). List any missing skill in one line each.
6. **This project.** Outside a git repository, say so in one line and stop.
   Otherwise list the six items `/pact:inscribe` sets up, each as "here" with
   its path, or "missing": what matters most ("Business drivers" in the
   instructions file), the threat model (a Markdown file whose name holds
   "threat model" in any spelling, or one the instructions file links to), the
   project's words (`CONTEXT.md`, or a word list the instructions file links
   to), where work is recorded, how to run the checks ("Checks"), and what else
   is sensitive here ("Sensitive work"). The instructions file is the project's
   `AGENTS.md`, or its `CLAUDE.md` when that is the only one. Check only that
   files, links and headings exist; write nothing. If any item is missing, end
   with one line: run `/pact:inscribe` (`pact-inscribe`) to set it up.
