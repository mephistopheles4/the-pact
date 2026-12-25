# One named person counts when an organization owns the app

The pin, `~/.pact/github.json`, named one account that answered two questions: who owns the app, and whose GitHub comments count as the owner's words. An organization never writes a comment, so with its app nobody's words counted.

## Decision

- **The pin can name a `person` beside the `owner`.** The owner is the account that owns the app. The person is whose words count. With no `person`, the owner is the person, so a personal app's pin is what it was, byte for byte.
- **The person is the account `gh` is signed in as at the first apply,** read only when GitHub says an organization owns the app. The apply prints who it took and how to undo it. A later apply under another account id refuses.
- **Exactly one person counts,** on each computer. No role or membership is read.
- **With a person pinned, the poster asks more of a comment:** the author's id as well as the login, and that GitHub doesn't show it as edited. A decision the bot posted confirms no read-back.
- **The organization app's pull requests still count as insiders' code.**

## Why

- **The signed-in account needs no new setting.** A setting that names the login needs the renderer, the builder and the bootstrap, plus a check against the same `gh` login, and a typo could name a colleague.
- **Colleagues can do more than write their own comments.** Anyone who can write to an organization's repository can edit another person's comment, and its owners can make a key for its app and write as the bot.
- **Pull requests stay as they are,** because the threat model already trusts whoever holds an app's key for code, never for words, and a session would otherwise refuse to check out its own work.

## Consequences

- **A wrong account at the first apply is caught only by the printed line.** Undoing it is moving one file aside and applying again.
- **A read-back confirmed only in chat stays pending** under an organization's app, unless the person posts a whole decision in the poster's layout from their own account. A plain "yes" moves nothing.
- **An older version refuses a pin that names a person,** and never falls back to the owner.
- **The person's login, and only that, may be a company-managed one:** a name, an underscore and the enterprise's short code, in the shape GitHub's docs give. The account id still decides who counts.
- **No real organization has tried it.** The tests use stand-ins for GitHub.

## How this was decided

- **2026-12-24.** PACT-418. The owner chose to fix it; the lead approved the spec.
