# A mod saves Claude Code's usage for the usage pause

**2026-12-23** (PACT-364). The usage pause had no figures in Claude Code's desktop app, because Claude Code gives them to a status line command and the desktop app runs none. The install now also puts a small Claude Code plugin in `~/.claude/skills/pact-usage/`. Its one hook, a mod, writes Claude Code's 5-hour and weekly figures to `~/.pact/usage/claude.json`, the file the usage hook already reads.

## What was tried first

An earlier option read the figures Grimoire's desktop plugin saves. The owner turned it down: it helped only people with Grimoire. The mod needs nothing beyond Claude Code.

## What was seen

- **On Windows, macOS and Linux, in CI** (Claude Code 2.1.354 and 2.1.357, a local stand-in for the API, no login): the pact's installer put the mod in a fresh home, Claude Code loaded it with no prompt, the mod wrote the figures, and the model was told of a passed line on its first tool result. All of it in `-p` and in the way the desktop app starts a session.
- **On the owner's Windows PC, signed in:** one short session wrote the real weekly figure.
- **Not run:** the desktop app's own window, VS Code, background sessions, and a signed-in session on macOS or Linux.

## What it doesn't reach

The desktop app's WSL sessions, its SSH sessions when the other machine has no pact, Claude Code before 2.1.286, and a setup that turns mods off. There the hook still says, once, that it can't see the usage.

## Choices

- `session.measure` and not `turn.complete`: it also fires inside a long turn, when a figure moves by a point.
- The mod asks Claude Code for the home folder, not its own folder's path: `~/.claude` may be a link, and the figures would then land beside its target. The review found this.
- Plain files, not a link into `~/.pact/`, so the install record tracks each one by its hash.
- When `~/.claude/skills` is a link, the install leaves the mod out and warns. Refusing would have stopped installs that worked before.
- The status line stays: older versions of Claude Code run it and no mod.
