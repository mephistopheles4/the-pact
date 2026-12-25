# An agent app's text is data and its PRs count

While an agent app is pinned, its text on GitHub is data like any other app's, and a pull request it opened can be insiders' code. The rules are in [agent apps](../agents/agent-apps.md), which changes [whose text counts](../agents/issue-tracker.md#whose-text-counts) and how a session posts. [ADR 0216](0216-agent-identity-comes-from-gh-app-auth.md) says how a session gets the app's identity.

## Decision

- **Pinned** means an app has an entry in `~/.pact/github.json` and its provider's gh-app-auth config is in place. A session counts an app as its own only when the pin has an entry for its harness's provider and `gh app-auth list` names that app.
- **The owner's account is the pin's `person`, else its `owner`** ([ADR 0240](0240-one-named-person-counts-when-an-organization-owns-the-app.md)), and the author checker stops unless `/user`, read with the owner's own login, returns its login and id.
- **Every app's comments, labels and pull request text are data,** the pinned agent apps' included. The owner's "from chat" mark retires for app-written comments, and a label an app applied doesn't count: the tier is the owner's word.
- **A pull request is insiders' code** when the owner's account or a pinned agent app opened it, from a branch in this repo, with every commit's author and committer the owner or a pinned agent app.
- **A pinned app matches by `bot_id` and type `Bot`,** never by login, name or email.
- **The author checker,** `gates/tracker-authors.mts`, reads the pin and uses the same definition.

## Why

- **Without it, every pull request an agent opens is outsiders' code,** which no session here may check out or run.
- **The app is what tells an agent's writes apart from the owner's.** So its text must not count as a decision, and its pull requests must count as code the owner's own sessions run.
- **Matching by id and type** closes the lookalike login and the foreign bot, such as a Codex connector.

## Consequences

- **With no app pinned, every rule reads as the tracker doc has it,** and every app's pull request is outsiders' code.
- **A bad pin never widens trust.** The checker stops on a malformed file, a `/user` that isn't the pinned person, or the pin's owner with none, and a bot that isn't the pinned one, and drops an app whose record differs, so its pull requests are outsiders' code.
- **Whoever holds the app's key can open pull requests that count as insiders' code,** until the key is deleted on GitHub. The threat model accepts this under "Who counts as you".

## How this was decided

- **2026-11-22.** #605, the fourth ticket of #599. It also changed the pact's hard stop on merging a pull request the owner didn't open. The pact has no such stop now: a merge is a checkpoint ([ADR 0165](0165-every-checkpoint-is-one-kind.md)).
- **2026-12-18.** PACT-287: the app comes from gh-app-auth, so an app counts as pinned when its config is in place, and a session reads `gh app-auth list` in place of the old helper's status.
- **2026-12-23.** PACT-407 rewrote the page to say what holds.
- **2026-12-24.** PACT-418: with an organization's app, the pin names a person beside the owner, since an organization writes no comment.
