# No read looks for this machine's paths

The read before a post, and the read of commits before a push, look for a secret and a personal detail. Neither looks for a path on this machine. A user or host name, inside a path or on its own, and a home path are not personal details there. [`pact/posting.md`](../../pact/posting.md) tells a session that posts or pushes so, and [ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md) has what the read does look for.

## Why

- **It held back ordinary reports.** With the temp folder on a drive folder that names nobody, a lens report citing a scratch or test-output path stayed local, since a refused report may not be edited or rerun.
- **The owner asked** (in chat, 2026-11-08): "delete the rules about local paths, it's inevitable and it just creates friction", and "there is nothing secret about the paths you posted".
- **It came back once already.** #368 took paths out of the read before posting. A rewrite of the review procedure (#464 T2) brought them back, with nothing checking it against #368. So [the rule reasons](../rule-reasons.md#what-no-read-looks-for) say a rewrite of the read adds no path item.

## The risk

A path that says something about the owner, such as a user name or a project folder's name, can reach a post or a push with no read looking for it. The threat model accepts a revealing path under [Posts are public](../threat-model.md#accepted-threat-classes).

## How this was decided

- **2026-10-23.** #368, in the owner's chat: paths leave the read before posting, and a user or host name stays a personal detail. The owner accepted the wider risk. ADR 0098 held this.
- **2026-11-08.** #506 took the path item out of the push read too. #507 then dropped user and host names, and the scrub of recorded test output ([ADR 0145](0145-record-mode-writes-the-output-as-printed.md)).
- **2026-12-23.** PACT-405 rewrote the page to say what holds, took in what was still true of ADR 0098, and deleted that page.
