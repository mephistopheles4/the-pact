# Scriptorium

Scriptorium is an offline page that edits your pact configuration: the workflow
with its lenses and skills, the tiers, the settings and the agents. Type
`/pact:scriptorium` (`pact-scriptorium` in Codex and Antigravity) to build yours
at `~/.pact/scriptorium.html`, and open it in a browser. Build it again after your
skills, commands, agents or configuration change. What goes into it is in the
**The builder page** entry of [the install notes for agents](agents/install.md), and
where it may be written in [ADR 0174](adr/0174-the-scriptorium-page-shows-the-harnesses-and-lives-in-the-pact-folder.md).

<!-- toc -->

- [Around the page](#around-the-page)
- [Settings](#settings)
- [Agents](#agents)
- [The canvas and playbooks](#the-canvas-and-playbooks)
- [Skills and their status](#skills-and-their-status)
- [Playbooks of your own](#playbooks-of-your-own)
- [Sensitive work as settings](#sensitive-work-as-settings)
- [Saving](#saving)
- [What the page keeps and sends](#what-the-page-keeps-and-sends)

<!-- /toc -->

## Around the page

- **Everyday:** Skills, Commands and Presets sit at the top. A preset fills the
  page with a saved setup, and nothing is written until you save.
- **Advanced:** Settings, Agents and The pact are folded behind the Advanced button.
- Beside them are a tour, Reset, the light and dark switch, and Export.
- **The short guide** under the header goes away with Dismiss and comes back with
  Show guide, or when you reload the page.

## Settings

- **The weekly and 5-hour limits:** before anything expensive, a session gives the
  figure and a rough cost, and above the limit going on is a checkpoint. The weekly limit is
  on by default; the 5-hour one is off until you set it. Off means no figure and
  no line in the rules. How the figures are read is in
  [The usage hook](install.md#the-usage-hook).
- **The auto-compact window:** Claude Code compacts a session a little below this
  size. In every app, from 80000 tokens under it, a hook asks the session each turn to
  keep a hand-off file, which comes back after compaction. Off removes the hooks. More in
  [the window and its hooks](install.md#the-auto-compact-window-and-its-hooks).
- **Pact commands and Pact tools:** one switch each. A tool that is on adds its rule to the
  rules file; the dry run with `--review-folder` shows it. Each tool's guide has the rest:
  [poster](poster.md), [cleaner](cleaner.md), [clef](clef.md), [signet](signet.md),
  [linear-app](linear-app.md) and [agent identity](agent-identity.md). Under signet you pick
  the password manager its setup uses.
- **Moves, Tiers and Sensitive work:** their words, and the tiers' names, order and
  number. The efforts are under Agents. Undo, above the tiers, puts back one you removed, in every playbook.

## Agents

- **Your sessions:** pick an app, then set whether the pact installs into it, its
  planning, building and light models, and the effort for each at each tier. A
  change is for that app alone: the page writes every app's effort into the cell, so the
  others stay as they were.
- **Light effort** is for a stage you set to run on the light model, under the stage's
  model on the canvas. The tier table gets a Light column once a stage does, or once you change a light effort.
- **Copy these efforts to the other apps** gives each the nearest effort it takes.
- **Sensitive work** follows its tier's efforts until you give it its own.
- **What a saved configuration holds beyond this** still loads, shows and is saved
  as it was: a tier with no plan, a tier on a model of its own, one agent's model in
  one app, or an effort for an app the page doesn't know. Each shows with a button or a
  menu that ends it. An effort for an unknown app has to go before you save to a folder:
  take it out, or add the app. Models listed under `models` in `builder.json` are
  offered in the menus; edit that list in the file.
- **Agents:** each agent's model, effort, prompt and tools. Below them are the lens
  roster, the qualities, the cost limits, how the apps differ, what each app receives, and a form
  for an app of your own.

## The canvas and playbooks

- **Playbook** picks which workflow the canvas shows. Below it, read that playbook
  as a table or step by step.
- **Inspect** shows only what you select on the canvas.
- **Run it through** plays the playbook at the tier you pick, with the sensitive
  route on or off. A skill the session uses shows green. One it offers, or uses only
  under a condition written in words, shows amber. Skills play in the order the stage runs them.

## Skills and their status

Each skill is Installed, Missing or Unscanned. A browser can't look at your disk,
so only a page that `/pact:scriptorium` built knows what you have, as it was at
that moment. The page the installer's first run builds has no list of your skills, so
it can show one you have as Missing. A pact command's status follows your Commands setting.

## Playbooks of your own

Ask in chat for a new workflow or a change to one, or write it yourself:

1. Put its text in `~/.pact/blocks/`, as `workflow-<id>.md`. Open it with the
   line that sends a session to `~/.pact/work.md`, copied from a shipped playbook.
2. Add `{ "id": "<id>", "file": "workflow-<id>.md" }` to `workflows` in
   `~/.pact/config.json`.
   With no such file yet, start it as `{ "schema": 1, "base": "default" }`.
3. Add its row to the Workflow table, or no session finds it. Copy the whole table
   from your rules file into `~/.pact/blocks/workflow.md`, add the row, and add
   `{ "mark": "workflow", "op": "replace", "file": "workflow.md" }` to `edits` in
   `~/.pact/config.json`. The
   [example configuration](../examples/pact-config/config-parts.json) has an edit of
   this kind.
4. Run the install's dry run, then its apply.

To change a playbook the pact ships, do steps 1, 2 and 4 with that playbook's own id.

- **Limits.** At most 12 entries. An id is 1 to 64 lowercase letters, digits and
  hyphens, used once, and not a Windows device name. The file is a flat lowercase
  `.md` name of at most 64 characters before `.md`, so an id of up to 55 fits
  `workflow-<id>.md`. Its text is at most 16 KiB.
- **Your own Workflow table.** If your configuration replaces the `workflow` part,
  a playbook the pact ships later installs its file, but you add its row.
- **Never edit `~/.pact/workflows/`.** The install writes that folder. It refuses
  when a new playbook would land on a file it didn't put there, and it counts an
  edit to one it did as drift. Edit the block.
- **In a builder file,** `playbooks` holds 1 to 12 playbooks, and exactly one is
  the default. `kind` is `coding` or `general`: in a `general` one that isn't the
  default, offering half a lens pair draws no warning.
- **Skill packs** a playbook lists are names only. The install never fetches them.
- **The Sensitive route column** in Social Media Post says what to check before
  publishing. In Website it sends that part to Software Delivery. A playbook of your own with that column,
  its header in plain text, gets the
  [sensitive-work list](install.md#updating-later) above its stage table when it
  installs; leave the list out of the block, and never copy an installed
  file back as one, or a saved edit of the list can land in it twice. The
  playbook offers the security pair only where its own table says so.

## Sensitive work as settings

The page saves your labels and their route as data, in the `sensitive` key, and
the pact's wording goes around them. The install writes them above the stage table of
every playbook with a `Sensitive route` column. A saved playbook never holds the list,
so a label you change later still reaches it. The key's fields and limits are in
[Updating later](install.md#updating-later).

## Saving

1. **Export** shows the configuration and agent files a save would write, with
   anything to fix first. A save to a folder also updates `builder.json`.
2. **Save to a folder** writes them into the folder you pick: choose `~/.pact`. In
   a browser with no folder picker, download each file and put it where the page
   says. Agent files are always downloads, for `~/.claude/agents`.
3. **Run the install's dry run** and read it
   ([install](install.md#4-run-the-dry-run-and-read-it)). Nothing takes effect until
   the install applies.

A save writes `"base": "default"` and only the parts that differ from the pact's
default, so every other part follows the default as it changes. Into a folder, it
keeps the settings, commands, tools, decision model, harnesses and agent settings you
didn't change, and copies the old `config.json` and `builder.json` to `.bak` files. It
writes nothing when it can't read the `config.json` there. If either file changed since this
page last saved it, the page says what it wrote over.

**A save does not keep these:**

- **The coverage hint's names,** `coverage` in `tools` and `jev` as the `decision-model`:
  the pact removed the hint.
- **`edits` and `workflows` you wrote by hand** since the page was built. Build the
  page again first.

A downloaded `config.json` holds the settings and agent settings the page shows, and
never reads your file. Before you put it in place, copy across your `commands`,
`commandsOff`, `tools`, `decision-model` and `harnesses`, or the next install goes
without them. If the page isn't the one `/pact:scriptorium` built, it doesn't know your
`settings` and `agents` either: copy those too.

## What the page keeps and sends

It sends nothing: its content policy refuses every connection. It keeps none of
your choices either, so reload before you save and they are gone. The browser
remembers only the light or dark choice and the panel sizes. The file itself holds
your skill, command and agent lists in plain text, so keep it out of any repo.
