# The builder is part of the pact

Every install puts in place the `/pact:scriptorium` command and the builder kit it runs from. So a person builds their own Scriptorium page from their home folder, with no clone. The page ships presets, starts from one, and binds skills to the workflow's stages.

## The command and the kit

- **`/pact:scriptorium` always installs,** and no configuration turns it off. A session can start it too, when a person asks in their own words to see or change their pact setup: its file leaves `disable-model-invocation` off, and its description says when. It opens the page before any list, check or question.
- **The kit** is what `builder/build.mts` reads, and the script that saves what the page sends, copied into `~/.pact/builder/` in the repo's own layout: the builder and its parts, the page and its script, the presets, the default configuration, the pact's agents, commands, workflows and procedures, the renderer and the harness code, the brand mark and the example builder file.
  - `BUILDER_KIT` and its patterns list the kit, in one place ([ADR 0238](0238-each-shared-list-has-one-home.md)). The install refuses half a kit, and seam A, the install's check of the files it stages, refuses a builder file the kit doesn't list.
  - The rules go in unrendered, as `pact/rules.source.md`, a copy the install makes before the render. A commit that holds one is refused.
  - The kit holds no file named `CLAUDE.md`, so Claude Code never loads it as rules.
- **Where the builder writes.** With no `--out`, the page goes to one fixed path, `~/.pact/scriptorium.html`, and replaces the last one ([ADR 0171](0171-the-scriptorium-page-has-a-fixed-path.md)). Given `--out`, it writes only a new file, outside the clone, the kit, the Claude home folder, any `.claude` or `.pact` folder and any git work tree, since a page carries the person's lists in plain text.
- **`--texts`** prints each part a builder file changes, as the page saves it, so the command can compare a part it carried over with the person's own block, byte for byte.
- **It runs on Node 24.15 or later,** and an installed kit never rebuilds its own page.

## Presets, tiers and skills

- **A preset is a builder file:** the parts it changes, its models and its agent files. Six ship in `builder/presets/`: Level 1 · Beginner and Level 2 · Intermediate, on two tiers; Level 3 · Full, Level 3 · Matt Pocock skills and Level 3 · Superpowers skills; and Ultra Code. Each carries its own tiers and sensitive route. The build checks each like any builder file. The Presets dialog, and a shared preset opened from a file, show a checklist, one row per section, before anything is taken, and Undo takes it back. Nothing is written until a setup is sent and saved.
- **The page starts from Level 3 · Full.** A builder file that changes no part opens on it, and Reset comes back to it. A file that brings parts of its own opens on those.
- **Skills bind to stages, never to moves.** The moves are upheld at all times. A skill or command is a node on a workflow stage, offered or used, at the tiers it names. A builder file's old `presets` and `workflows` keys are refused.
- **The tiers are a list,** one to six, lightest first, each with an id that the stages, the offers and the sensitive route point at. The pact's default has three.

## The commands

The commands are listed in [the reference](../reference.md#pact-commands).

- **One namespace:** `/pact:<name>` in Claude Code, `pact-<name>` in Codex and Antigravity, so typing the pact's name finds them all. Flat names such as `/scry` showed no one that the pact had commands.
- **The safe ones are on by default,** and the configuration's `commandsOff` turns one off. Its `commands` list turns on an opt-in one.
- **`make-it-so` is opt-in.** It accepts every recommendation at once, so nobody should get it by accident.
- **The page sets them.** Until one is set there, a save keeps both lists as the folder's `config.json` has them.

## Why

- **A builder only clone-holders could run excluded most people.** The skill once lived in this repo, so building a page meant cloning the pact. The owner's call: the builder is part of the pact, so it installs with it.
- **Always on, because nothing is lost by having it.** The command only runs when a person types it or asks to see or change their setup, and the kit sits in the pact's own folder. Making it opt-in would add a setting with no safety behind it.
- **Starting from a full workflow teaches more than a blank one.** A new person sees the lenses and skills at work and trims, rather than building from nothing.

- **The page leads, and the chat follows.** While only typing the command started it, a session asked about the setup answered in chat, and the person never saw the page. The owner thinks better with it in front of them.

## What was weighed

- **Opening the last saved page first.** Not taken: it can hold old settings, and sending from it would put them back. A fresh render took about 2 seconds.
- **Filling the open page live from the chat.** Not taken: it needs code in the page and in Grimoire. The agent changes the file the page is built from, and builds it again.

- **The kit opt-in,** with `scriptorium` in the `commands` list. Planned in #203; reversed by the owner. A configuration that still lists it is accepted.
- **The kit importing only what it lists, checked by the gate.** Dropped under [ADR 0069](0069-the-pact-is-vetted-like-a-skill.md): the gate checks what each file is and where it goes, not what code imports.
- **Presets as text added after a move,** the first preset model. Not kept: a move is a practice, and binding a skill to one told the person how to practise it.
- **A plugin wrapper for the namespace.** Not taken: a `pact/` folder under Claude Code's commands gives it without one.
- **A cap on each command's word count.** Not taken; no reason was recorded.

## How this was decided

- **2026-10-12** on #262, phases 2 and 3, with #203's builder kit folded in: the owner's decisions in chat.
- **2026-11-30.** PACT-141 named the commands `/pact:<name>` and turned the safe ones on by default. Its reasons came from [spec 0015](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0015-pact-commands-help-and-live-visibility.md), which the repo no longer holds.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
- **2026-12-24.** PACT-450: the list of the kit's files is in one place, not two copies a test held equal.
- **2026-12-24.** PACT-409: the Node version is 24.15, as the install asks for.
- **2026-12-27.** PACT-504: a session can start the command, and the page opens first.
- **2026-12-24.** PACT-154: the kit holds the save script, and the page sends its setup instead of saving it ([ADR 0241](0241-the-scriptorium-page-sends-its-setup-to-the-agent.md)).
