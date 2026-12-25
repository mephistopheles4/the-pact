# One person counts when an organization owns the app

PACT-418. Someone who works only in an organization makes the app under it. The app could post, but the pact stopped taking that person's own GitHub comments as the owner's words, because the pin held one account, the organization. Now the pin can name a person too ([ADR 0240](../adr/0240-one-named-person-counts-when-an-organization-owns-the-app.md)).

- **The apply** pins the account `gh` is signed in as, when GitHub says an organization owns the app, and prints who that is and how to undo it. Another account at a later apply is refused (`identity-pin-person`).
- **An app `gh` can't read** gets a way out of its own: GitHub may hide an organization's private app from a member who doesn't manage it.
- **The poster,** with a person pinned, takes only that person's own comment, by id and not shown as edited. A decision the bot posted confirms no read-back.
- **The author checker** compares `/user` with the person. The app must still be the organization's.
- **The person's login may be one a company manages,** such as `jo_corp`, in the shape GitHub's docs give. The app owner's login may not.
- **A personal app sees no change.** Its pin is the same bytes, and the apply makes no new read.
- **Not seen yet:** an apply, a post or a checker run with a real organization's app.

## Record

- PACT-418: the owner's decision, the spec, the review rounds, the lead's approval and the Test record.
