# The machine is trusted, and its guards catch mistakes

Amends [ADR 0154](0154-threat-models-are-boundaries-first-and-capped.md)'s scope (spec 0007 S2 items 63 to 70, 73 and 75). The programs, processes and agents the owner starts on the machine, sessions and lenses included, are trusted. The pact guards against their mistakes, never against their turning hostile; one steered by outside text stays in scope. The owner, by voice: "Whatever I start running on my machine, whether it's a process or an agent, we shouldn't be fighting it ... when we protect against mistakes, we don't need to be as robust as protecting against attackers."

## What changed

- **The tree check catches a lens's mistakes.** Its second run may be read from anywhere; a lens that forges it is accepted under Review rests on rules.
- **The install** keeps its temp-then-replace write and every check on what comes from the clone. It loses the checks that re-read something to catch a change between two moments, the file modes set against other accounts, and the refusal of a `NODE_OPTIONS` preload.
- **Clef's supervisor takes no token.** Any program on the machine may call it; `Host` and `Origin` still keep web pages out.
- **The cleaner, the poster and the hand-off hook** lose their swap, hooks and planted-link re-checks and the hand-off folder's owner-only mode.
- **No rule keeps the owner's user name, home path or live settings' names out of a post or a commit.** "Never post a secret" stays.
- **Releases need no app or key** (spec 0007 S2 item 74): the release job tags candidates with its own token, and only the owner creates a stable tag, so [ADR 0173](0173-the-threat-model-takes-codex-and-antigravity.md)'s release app and its key are gone.
- **The threat model** files what starts and ends on the machine as the machine's and drops its hostile-agent lines and open gaps.

## What stays

Amended by `PACT-354` (2026-12-20, ticket T3 of PACT-344): the tree check is gone. Each Codex lens and `scout` pass runs through `lens-run.mjs`, a wrapper that runs a read-only `codex exec` with no flag taken from the caller, on the Codex path pinned at install, under an allow rule the owner adds at Codex's prompt for exactly that command; the operating system refuses its writes, a hostile lens's included. The tree check's lines below stand as history. What still gets past it is in the threat model.

Amended by `PACT-259` (2026-12-10, the PACT-254 spec's S4.4): through the shim, `gh-app` runs `gh`'s local commands (`--version`, `--help`, `help`, `completion`, `extension list`, `alias list`, `config list`, `config get` not naming `oauth_token`, and `auth status` with no `-t`) with no token on the placeholder login, and refuses every other `auth`, `extension`, `alias` and `config` command and any other leading flag. Its `-R` entry keeps the refusals below whole. `gh-app.mjs git` lets `core.editor` and `sequence.editor` through.

Amended by [ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md) (`PACT-287`, 2026-12-18): `gh-app` and its shim are gone, and the PACT-259 amendment above with them; the guard denies `gh`'s `auth`, `extension`, `alias` and `config set` writes, and gh-app-auth subcommands but `exec`, `list` and help.

Guards at the outside boundary: outside tracker and pull request text, outsiders' code, a clone's files and programs, downloads and the network, release tags, and secrets leaving in a post. Rules on whose words count, since they stop outside text passed on by a steered session from counting as the owner's. The deny and ask rules, as speed bumps. `gh-app`'s refusals of `auth`, `extension`, `alias`, `config` and a leading flag, which keep the bot's token out of the owner's own `gh` login and settings.

## What it costs

- A program or agent on the machine that does turn hostile, such as a lens steered by what it reads, meets no race or forgery check. What it sends out still counts under Text steers a session.
- Other accounts on the machine can read backups, Clef's run files and hand-off notes the install and tools wrote with default modes.

## Added from spec 0007: what else was accepted

PACT-105 and PACT-256. [The spec](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0007-harness-agnostic-pact.md) is gone from the repo (PACT-269).

- **The tree check detects and restores nothing.** What other work trees change in the git record they share is reported, not counted.
- **Accepted by the owner:** a Codex lens can read and send, and it may read with `git`, which runs a program a planted `.git` config names.
