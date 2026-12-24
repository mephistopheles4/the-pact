# The machine is trusted, and its guards catch mistakes

The programs, processes and agents the owner starts on the machine, sessions and lenses included, are trusted. The pact guards against their mistakes, never against their turning hostile. One steered by outside text stays in scope. [ADR 0154](0154-threat-models-are-boundaries-first.md) puts the machine out of scope; this page says what that means for the pact's own guards.

The owner, by voice: "Whatever I start running on my machine, whether it's a process or an agent, we shouldn't be fighting it ... when we protect against mistakes, we don't need to be as robust as protecting against attackers."

## What it means for each guard

- **The tree check catches a lens's mistakes.** A lens that forges its second run is accepted, under the [threat model](../threat-model.md)'s class "Review rests on rules". The check detects a change and restores nothing. What other work trees change in the git record they share is reported, not counted.
- **The install** keeps its temp-then-replace write and every check on what comes from the clone. It makes no check for a swap only a hostile program would make, and doesn't refuse a `NODE_OPTIONS` preload. It sets almost no file mode against other accounts: the agent identity files and the bootstrap's list of clones are owner-only.
- **Clef's supervisor takes no token.** Any program on the machine may call it. Its checks on `Host` and `Origin` keep web pages out.
- **The cleaner, the poster and the hand-off hook** don't check for what only a hostile program on the machine would do, such as a swap between a read and the call that follows it. The cleaner's show list is owner-only and may not be a link. The hand-off folder has no owner-only mode.
- **No rule keeps the owner's user name, home path or live settings' names out of a post or a commit.** "Never post a secret" stays.
- **Releases need no app or key:** the release workflow makes the tag with its own token ([ADR 0223](0223-releases-by-release-pr-and-a-launcher-published-once.md)).
- **The threat model** files what starts and ends on the machine as the machine's.

## What stays

- **Guards at the outside boundary:** outside tracker and pull request text, outsiders' code, a clone's files and programs, downloads and the network, release tags, and secrets leaving in a post.
- **Rules on whose words count,** since they stop outside text passed on by a steered session from counting as the owner's.
- **The deny and ask rules, and the guard hook,** as speed bumps. With `agent-identity` on, the hook denies the ordinary command shapes that would change who a session acts as: `gh`'s `auth`, `extension`, `alias` and `config` writes, and gh-app-auth subcommands but `exec`, `list` and help among them ([ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md)). They keep a session's mistake out of the owner's own `gh` login and settings.

## What it costs

- A program or agent on the machine that does turn hostile, such as a lens steered by what it reads, meets no race or forgery check. What it sends out still counts, under the threat model's class "Text steers a session".
- Other accounts on the machine can read the backups and hand-off notes the install and the hook write with default modes.
- **Accepted by the owner:** a Codex lens can read and send, and it may read with `git`, which runs a program a planted `.git` config names.

## How this was decided

- **2026-11-26.** PACT-105 (spec 0007, S2 items 63 to 76), on the owner's words above. [The log](../log/2026-11-26-the-trusted-machine.md) lists each check that went.
- **2026-12-18.** PACT-287: the pact's own `gh` helper went, and its refusals with it. The guard's identity rows stand in their place.
- **2026-12-23.** PACT-407 rewrote the page to say what holds. It no longer counts Clef's run files among what other accounts can read, since Clef sets owner-only modes.
