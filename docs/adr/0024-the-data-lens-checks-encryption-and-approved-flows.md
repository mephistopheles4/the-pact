# The data lens checks encryption and approved flows

`data-lens` asks two questions beyond where data is stored and where it leaks: is each secret or personal item encrypted where it leaves the machine, and is each flow that takes data out approved by something it can name?

- **The threat model comes first.** The lens reads the handed guide and the project's threat model before anything else ([ADR 0154](0154-threat-models-are-boundaries-first.md)). A leak the guide clears, a named control holds, or an accepted class covers needs no finding.
- **Encryption.** A secret or personal item stored or sent unencrypted past a boundary is a `high` finding. A secret in source or in a log is `high` even on the machine.
- **Approved flows.** For each outward flow, the lens names what approves it, or writes `not approved`, which is `high`.
- **The checklist matches.** Beside LINDDUN, it carries the OWASP ASVS 5.0.0 chapters V11 Cryptography, V12 Secure Communication, V13 Configuration, V14 Data Protection and V16 Security Logging and Error Handling, with their titles.
- **The word is "unencrypted",** never "in the clear", which reads as a verdict of "clear".

The text itself is in [`pact/agents/data-lens.md`](../../pact/agents/data-lens.md).

## Why

- **They are the owner's words for the lens's question:** "The data lens is a little similar, but more towards the data privacy side. Is our data always encrypted, at rest, and in transit? Does it stay private according to the app rules or specs? If data goes out of the app somewhere, where does it go to? And is that an approved data flow?"
- **Encryption needs its chapters.** Judging encryption at rest and in transit without V11 and V12 would leave the lens without a checklist for it.

## How this was decided

- **2026-10-07** — Decided in mephistopheles4/the-pact#100. The owner's words came in chat at the contract interview and were folded in at `7575cac`; the "go" on the contract is `6f9eefb`. In run 62 the lens wrote a headline ending "kept in clear", which the headline rule of the time banned; the owner's "I agree with build-100's fix" (relayed) chose "unencrypted", built in `1f65c9f`.
- **2026-11-12.** #543 put the threat model first, and narrowed encryption and flows to what passes a boundary.
- **2026-12-23.** PACT-403: the page states the lens's steps as they are now.
