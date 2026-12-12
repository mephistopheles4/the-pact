# Scriptorium

Scriptorium is an offline page that edits your pact configuration: the workflow
with its lenses and skills, the tiers, the settings and the agents. Type
`/pact:scriptorium` (`pact-scriptorium` in Codex and Antigravity) to build yours
at `~/.pact/scriptorium.html`, and open it in a browser. Build it again after your
skills, commands, agents or configuration change. What goes into it, and where it
may be written, is in [the builder page](agents/install.md) and
[ADR 0171](adr/0171-the-scriptorium-page-has-a-fixed-path-in-the-claude-home.md).

## Around the page

- **Everyday:** Skills, Commands and Presets sit at the top. A preset fills the
  page with a saved setup, and nothing is written until you save.
- **Advanced:** Settings, Agents, Harnesses and The pact are folded behind the
  Advanced button.
- Beside them are a tour, Reset, the light and dark switch, and Export.
- **The short guide** under the header goes away with Dismiss and comes back with
  Show guide, or when you reload the page.

## The canvas and playbooks

- **Playbook** picks which workflow the canvas shows. Below it, read that playbook
  as a table or step by step.
- **Inspect** shows only what you select on the canvas.
- **Run it through** plays the playbook at the tier you pick, with the sensitive
  route on or off. A skill the session uses shows green. One it only offers shows
  amber. Skills play in the order the stage runs them.

## Skills and their status

Each skill is Installed, Missing or Unscanned. A browser can't look at your disk,
so only a page that `/pact:scriptorium` built knows what you have, as it was at
that moment. A pact command's status follows your Commands setting.

## Playbooks of your own

Ask in chat for a new workflow or a change to one, or write it yourself:

1. Put its text in `~/.pact/blocks/`, as `workflow-<id>.md`.
2. Add `{ "id": "<id>", "file": "workflow-<id>.md" }` to `workflows` in
   `~/.pact/config.json`.
3. Add its row to the Workflow table, with an edit to the `workflow` part. A
   session finds a playbook through that table, so the file alone isn't enough.
4. Run the install.

- **Limits.** At most 12 entries. An id is 1 to 64 lowercase letters, digits and
  hyphens, used once, and not a Windows device name. The file is a flat lowercase
  `.md` name, and its text is at most 16 KiB.
- **Your own Workflow table.** If your configuration replaces the `workflow` part,
  a playbook the pact ships later installs its file, but you add its row.
- **Never edit `~/.pact/workflows/`.** The install writes that folder. It refuses
  when a new playbook would land on a file it didn't put there, and it counts an
  edit to one it did as drift. Edit the block.
- **In a builder file,** `playbooks` holds 1 to 12 playbooks, and exactly one is
  the default. `kind` is `coding` or `general`: in a `general` one, offering half
  a lens pair draws no warning.
- **Skill packs** a playbook lists are names only. The install never fetches them.
- **The Sensitive route column** in the Social Media Post and Website playbooks
  says what to check before publishing. It adds nothing to the
  [sensitive-work list](install.md#updating-later).

## Sensitive work as settings

The page saves your labels and their route as data, in the `sensitive` key, and
the pact's wording goes around them. The key's fields and limits are in
[Updating later](install.md#updating-later).

## Saving

1. **Export** shows each file a save would write, with anything to fix first.
2. **Save to a folder** writes them into the folder you pick: choose `~/.pact`. In
   a browser with no folder picker, download each file and put it where the page
   says. Agent files are always downloads, for `~/.claude/agents`.
3. **Run the install's dry run** and read it
   ([install](install.md#4-run-the-dry-run-and-read-it)). Nothing takes effect until
   the install applies.

A save writes `"base": "default"` and only the parts that differ from the pact's
default, so every other part follows the default as it changes. Into a folder, it
keeps the commands, tools, decision model, harnesses and agent settings you didn't
change, and copies the old `config.json` and `builder.json` to `.bak` files. It
writes nothing when it can't read the `config.json` there.

A downloaded `config.json` can't see yours. First copy across your `commands`,
`commandsOff`, `tools` and `harnesses`, or the next install goes without them.

## What the page keeps and sends

It sends nothing: its content policy refuses every connection. It keeps none of
your choices either, so reload before you save and they are gone. The browser
remembers only the light or dark choice and the panel sizes. The file itself holds
your skill, command and agent lists in plain text, so keep it out of any repo.
