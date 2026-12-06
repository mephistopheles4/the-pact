# 2026-12-06: the cloud setup is retired for now (`PACT-191`)

The owner asked to retire the cloud setup for now: it wasn't working, and every change to the pact text still regenerated it, kept its tests passing and asked for a re-paste.

- **Gone:** `cloud-sessions/` (the generator, `CLAUDE.cloud.md`, both setup scripts, the templates, the test drivers and the Node release keys), `gate/tests/cloud-sessions.test.mjs` with its 41 tests, and the three skip-list lines that named it.
- **Changed to follow:** the `#482` parity test no longer imports the generator, and still holds the renderer and the installer equal; the type-check baseline drops the generator's entry; AGENTS.md drops `cloud-sessions/` from Read closely; and Scriptorium no longer says the cloud setup uses a window or will fetch skill sources.
- **Kept:** every rule about what a cloud session may do, and the `skills` key, which nothing fetches now.
- **Docs and the threat model** stop describing the cloud copy, and the threat model no longer lists its pins.
- **Recorded in ADR 0191,** with the way back: revert the `PACT-191:` commit and regenerate. It supersedes ADRs 0038, 0088 and 0091, and 0094 in part. Spec 0029 holds the full list.
- **The owner clears the cloud environment's setup field by hand.** The pasted script is self-contained, so it keeps installing the old copy until then.

## Record

- Issue: `PACT-191`. Its spec (drafts 2 to 5), Design round 1 with both lens reports, the relayed build decision and the Test record are comments on it.
