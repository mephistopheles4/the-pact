# The pact has a default configuration, and a configuration names skill sources

A home install with no `~/.pact/config.json` renders the pact's default configuration: Level 3 · Full, the one the Scriptorium page starts from. And a configuration, or a builder file, may carry a `skills` list that names skill folders in pinned repos. Nothing fetches them today ([ADR 0191](0191-the-cloud-setup-is-retired-for-now.md)).

## The default

- **One source, one generated copy.** `builder/presets/level-3-full.json` is the one file to edit. `node builder/default-config.mjs` writes `builder/default-config/` from it, exactly as the page saves that preset taken whole: both compile with `builder/parts.mjs`, and a gate test holds their files equal. `--check` exits 1 on a stale copy. A preset that sets agent files can't be the default.
- **It counts as a configuration.** The dry run names it with its digest, prints the security-defaults warning for the parts it edits, saying whether they changed since the last install, and `--apply` needs `--rendered-hash`. The install record holds the default's digest and no configuration file.
- **A person's own configuration is used whole,** and the default isn't mixed into it, unless it holds `"base": "default"`. Then each part, `sensitive` key or workflow the file leaves alone comes from the default, so a later change to the default reaches that person. The Scriptorium page saves that way. A file that holds `{"schema": 1}` alone renders the pact's own text.
- **A project install never takes the default,** and a project configuration still needs a home one of the person's.
- **When the person's own file is gone** since the last install, the dry run says so beside naming the default.
- **Where it ships.** The default folder and its generator are in the builder kit. An installed kit never regenerates the default.
- **A change to the default** takes no special route ([ADR 0139](0139-a-change-to-the-default-takes-no-special-route.md)).

## Skill sources

- **The list.** Each entry is `{ "repo": "owner/name", "commit": "<40 hex>", "paths": [...] }`: each repo once, compared without case, a full lowercase commit, and relative paths to skill folders, 100 at most in all.
- **One check, in three places.** The renderer (`config-skills`), the builder and its page refuse the same lists in the same words. They also refuse an owner or a path segment that starts with `-`, and a repo name that is only dots or ends in `.git`, so the list can't pass an option to git or name one repo twice.
- **The install prints them and fetches nothing.** The dry run shows a `skills:` block, with one line per path.
- **The default names none.**

## Before a pin moves

A `skills` entry pins a repo by commit, and a pin is only as good as the read behind it: no signature or advisory feed backs one. Before a commit in a `skills` list changes:

- **Where it comes from.** Confirm that the new commit is reachable from the repo's own default branch or a tag, not only through a fork.
- **The diff.** Read `git diff <old> <new> -- <each listed path>` in full, and check that each listed path exists at the new commit. The record names anything that adds a script, a hook, a fetch, a link or a send of session data to any host. A repo or path new to the list has no old commit: read its `SKILL.md` and scripts in full.
- **Stop and ask** on a link, or on a `.claude-plugin/` entry, in a listed skill.
- **A send goes to the owner first.** The owner approves each send of session data to an outside host before the new pin is committed.

## Why

- **Anyone can run the pact without building a configuration first.** That was the owner's request on #183.
- **One default everywhere, at a cost:** every install with no configuration sees the security-defaults warning at its dry run, and its apply needs the rendered hash.
- **Skills in the configuration, not in a setup script:** the list lives where a person's configuration lives, so each person's setup could fetch their own.

## How this was decided

- **2026-10-19** on #183: spec revision 7, signed off by the owner (D2 to D4, D12 and D13), with the default applying to every install (D3). A second part, which was to have the cloud setup read a configuration and fetch its skills, never shipped.
- **2026-11-07.** #484 dropped the rule that a change to the default takes the sensitive route.
- **2026-11-23.** PACT-96 took the six pinned skills out of the default.
- **2026-12-05.** PACT-169 added `"base": "default"`.
- **2026-12-06.** PACT-191 retired the cloud setup, the one thing that was to fetch skill sources.
- **2026-12-23.** PACT-402: "Before a pin moves" took in the reads from ADR 0091, which is deleted.
- **2026-12-23.** PACT-406 rewrote the page to say what holds.
