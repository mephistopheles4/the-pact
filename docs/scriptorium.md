# Scriptorium

Scriptorium is an offline page that edits your pact configuration: the workflow
with its lenses and skills, the tiers, the settings and the agents. Ask your agent,
in your own words, to see or change your pact setup, or type `/pact:scriptorium`
(`pact-scriptorium` in Codex and Antigravity). Your agent builds yours at
`~/.pact/scriptorium.html`, opens it, then talks with you about it. What goes into the page is in the
**The builder page** entry of [the install notes for agents](agents/install.md), and
where it may be written in [ADR 0174](adr/0174-the-scriptorium-page-shows-the-harnesses-and-lives-in-the-pact-folder.md).

<!-- toc -->

- [Seeing and changing your setup](#seeing-and-changing-your-setup)
- [Around the page](#around-the-page)
- [Settings](#settings)
- [Agents](#agents)
- [The canvas and playbooks](#the-canvas-and-playbooks)
- [Skills and their status](#skills-and-their-status)
- [Playbooks of your own](#playbooks-of-your-own)
- [Sensitive work as settings](#sensitive-work-as-settings)
- [Sending your setup](#sending-your-setup)
- [What the page keeps and sends](#what-the-page-keeps-and-sends)

<!-- /toc -->

## Seeing and changing your setup

- **To look,** ask. The page opens, and your agent says in one line what it may not
  show yet: skills, commands and agents you added since your builder file was written,
  and parts you edited by hand. Tell it before you send anything from that page: a save
  from it would drop those parts, so your agent first carries them in and builds it again.
- **To change something,** ask for the change or type the command. Your agent opens the
  page, then lists your skills, commands and agents and checks your builder file. It
  builds the page again if that changed anything, so wait with your own changes until it says the page is ready.
- **An answer you give in chat or by voice** goes into `~/.pact/builder.json`, or into
  `~/.pact/config.json` for a setting, a command, a tool, an app or an agent's model. Your
  agent keeps the file it replaces as `.bak`, builds the page again and opens the new one.
  Changes on the page that you have not sent are lost then, so it asks about them first.
  Neither file takes effect before an install, and what is in `builder.json` also needs
  you to press Send to your agent.
- **Where the page opens:** through [Grimoire](https://github.com/mephistopheles4/grimoire)
  when you have it, else in your browser. Where neither works, such as a session on another
  computer, your agent gives you the path and goes on in chat.

## Around the page

- **Everyday:** Skills, Commands and Presets sit at the top. A preset fills the
  page with a saved configuration, and nothing is written until you send it.
- **Advanced:** Settings, Agents and The pact are folded behind the Advanced button.
- Beside them are a tour, Reset, the light and dark switch, and Send to your agent.
- **The short guide** under the header goes away with Dismiss and comes back with
  Show guide, or when you reload the page.

## Settings

- **The weekly and 5-hour limits:** before anything expensive, a session gives the
  figure and a rough cost, and above the limit going on is a checkpoint. The weekly limit is
  on by default; the 5-hour one is off until you set it. Off means no figure and
  no line in the rules. How the figures are read is in
  [The usage hook](install.md#the-usage-hook).
- **The auto-compact window:** Claude Code compacts a session a little below this
  size. In every app, from 80000 tokens under it, a hook asks the session to update its
  hand-off file while that file is out of date, and the file comes back after compaction.
  Claude Code can get one earlier ask. Off removes the hooks. More in
  [the window and its hooks](install.md#the-auto-compact-window-and-its-hooks).
- **Pact commands and Pact tools:** one switch each. A tool that is on adds its rule to the
  rules file; the dry run with `--review-folder` shows it. Each tool's guide has the rest:
  [poster](poster.md), [cleaner](cleaner.md), [clef](clef.md), [signet](signet.md),
  [linear-app](linear-app.md), [athanor](athanor.md) and [agent identity](agent-identity.md). Under signet you pick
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
  menu that ends it. An effort for an unknown app has to go before a setup is saved:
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
so the page knows what you have only from the lists in your builder file, as they were
when your agent last wrote them. With no builder file yet, as on the page the installer's
first run builds or one opened just to look, it can show a skill you have as Missing.
A pact command's status follows your Commands setting.

## Playbooks of your own

Ask your agent for a new workflow or a change to one, and talk about it with the page
open. Or write it yourself:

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
  default, offering half a lens pair draws no warning. `notes` is optional: Markdown of
  your own, with any headings, lists and tables, which goes below the stage table as you
  wrote it. It takes no Windows line endings (carriage returns), no blank first or last line and no "Sensitive
  work" paragraph. Write a web address in it without its `https://`, which the page
  refuses, or keep that playbook as a block. The page shows notes and keeps them; to
  change them, ask your agent.
- **A shipped playbook your list leaves out.** Your `playbooks` list stands as it is, so
  one the pact ships later isn't in it, and its row would leave your Workflow table at
  the next save. The builder's check names each one, for your own presets too. Your
  agent adds its entry, or says why it stays out.
- **Skill packs** a playbook lists are names only. The install never fetches them.
- **The Sensitive route column** in Social Media Post says what to check before
  publishing. In Website and Article it sends that part to Software Delivery. A playbook of your own with that column,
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

## Sending your setup

1. **Send to your agent** hands your setup to the chat. When your agent opened the
   page inside its own app, which needs the [Grimoire](https://github.com/mephistopheles4/grimoire) plugin, it arrives there. Otherwise the page copies it, and you
   paste it into the chat; if the browser won't copy, the page shows the text for you to
   copy. If something needs a fix first, the page lists it and sends nothing.
2. **Your agent saves it.** It says what the setup changes, then runs the kit's script,
   `~/.pact/builder/builder/save.mjs`, which writes `config.json`, `blocks/` and
   `builder.json` into `~/.pact` and prints each changed line.
3. **An agent file waits for your yes.** It goes in `~/.claude/agents`, where every
   session reads it at once, with no install. Your agent shows you each one first. The file
   it replaces is kept as `<name>.md.bak`.
4. **Your agent runs the install's dry run** and shows it to you
   ([install](install.md#4-run-the-dry-run-and-read-it)). Nothing else takes effect until
   you say to install.

The setup carries a hash, so the script refuses one that changed on the way. It
also refuses a file outside those places, and a setup that holds a control or invisible
character, and says what to do next each time. A refused setup changes no file, so an
install goes on from what is saved.

A save writes `"base": "default"` and only the parts that differ from the pact's
default, so every other part follows the default as it changes. It
keeps the settings, commands, tools, decision model, harnesses and agent settings you
didn't change, and copies the old `config.json` and `builder.json` to `.bak` files. It
writes nothing when it can't read the `config.json` there. If either file changed since the
page's last save, it says what it wrote over. It remembers that save in
`~/.pact/last-setup.json`, so a change you send, undo and send again leaves nothing behind.

**A save does not keep these:**

- **The coverage hint's names,** `coverage` in `tools` and `jev` as the `decision-model`:
  the pact removed the hint.
- **`edits` and `workflows` you wrote by hand** since the page was built. Build the
  page again first.

**To save one yourself,** put the copied text in a file and run this, with `NODE_OPTIONS` cleared:

```sh
node "$HOME/.pact/builder/builder/save.mjs" <setup file>
```

`--agent <name>` writes that agent's file alone, and `--home <path>` stands in for your
home folder, for a practice run.

## What the page keeps and sends

Opened as a file, its content policy refuses every connection, and it sends nothing until you
press Send to your agent. Opened inside your agent's app through Grimoire, it talks to Grimoire's
service on your computer, which holds a setup until your agent takes it, and your agent can
read what is on the page before you press.

Sending or pasting puts the setup in the chat, so your model's provider gets it:

- your settings, the parts you changed, and the workflow and playbooks with the skills on them;
- the skill sources you list, with their repo names;
- the apps the pact installs into, and any you added;
- your own agent files, whole;
- the path of the save script, when it is outside your home folder; for a page built with
  `--home`, that path and that folder's.

Saving prints each changed line in the chat too, old lines of the files on your computer
included, so keep secrets out of those files. A copied setup may also sync with your clipboard
to your other devices. `last-setup.json` and the `.bak` files keep text you have since
removed from the page.

The page keeps none of your choices, so reload before you send and they are gone. The browser
remembers only the light or dark choice and the panel sizes. The file itself holds
your skill, command and agent lists in plain text, so keep it out of any repo.
