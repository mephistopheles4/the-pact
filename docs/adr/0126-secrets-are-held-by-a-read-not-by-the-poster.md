# Secrets and personal details are held by the read before a post, not by the poster

A session reads what it posts, and each commit it pushes where others can read it, for secrets and personal details, and never passes on a secret's value. [`pact/rules.md`](../../pact/rules.md) says so to every session and [`pact/posting.md`](../../pact/posting.md) says how. That read is judgment. No tool holds it, but for two narrow refusals in the poster.

- **The poster** refuses the value of a live environment secret, whatever its line ends (`secret/env`), and a hidden character (`text/hidden`). It matches no token shape, no password in a link and no email address.
- **A lens report** that the poster refuses for either, or in which the read finds a secret or a personal detail, stays local, and the owner is told where it is. Its findings still count.
- **What is no personal detail:** a user or host name, a home path and a settings name.
- **"Secrets" is no label of the sensitive-work list,** which is auth, crypto and data migrations.
- **A secret or personal detail is no security finding by that alone.** The threat-model guide's steps decide.
- **The data-lens** still inventories a product's secrets and personal data, and reports where they can leak.

## Why

Rules on secrets once stood in the lens files, the review procedure and the poster, and they cost more than they caught: too much friction, and an agent treated almost everything as personal. So they went (#441), but for the poster's two narrow refusals. In the owner's words: "that's exactly why we have the security lenses on data routes so yeah cut it and leave the lenses do their job."

The read came back, because nothing else looks at a session's own words before they reach a public tracker. It came back as one read, not as a list of shapes.

## What was weighed

- **Cutting the poster's environment-secret refusal too.** Not taken: it matches only the value of a secret-named variable in the poster's own environment, so it never fires on ordinary text. It sees no credential `gh` keeps in a credential store and no key in a file, and on the default install the poster is off.
- **Keeping the poster's token shapes.** Not taken: the owner declined it over false positives, shown the risk to their GitHub account.
- **A product's leaked key as an auth finding.** Not taken: a leaked credential is not by itself an auth finding. Its fix is Hardening, offered to the owner and never built unasked.

## The risk

A read by judgment can miss: the owner's credential or a personal detail can reach a public tracker, and a reviewed product's secret can reach a lens report. The owner accepted this on 2026-10-31. The [threat model](../threat-model.md) holds it under what leaves the machine.

## How this was decided

- **2026-10-31.** #441, thorough tier on the sensitive route. The removal, the security-finding clause and keeping `secret/env` were the owner's words, relayed by the lead. The owner accepted the risk after the security pair's read at Test.
- **2026-11-02 to 2026-12-23.** The read for secrets and personal details came back into the review procedure with #464 T2, and into the rules file with PACT-382 ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)). This page went on saying the pact had no such rule.
- **2026-12-23.** PACT-401 rewrote the page to say what holds, and renamed its file, which stated the old decision.
- **2026-12-29.** PACT-511: the poster's scan compares values whatever their line ends.
