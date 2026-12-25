# The poster refuses no session id

The poster's `id/session` rule is gone (#366): its scan no longer refuses a UUID, a `session_` id or a Claude Code session link, and the pull-request trailer exception that rule needed goes with it. The rules file's list of refusals that keep a lens report local drops the session id.

## Why

- **It refused ordinary work.** Claude Code names a session's scratchpad folder by the session's UUID, so every scratchpad path was refused (#366), and so was every GitHub image-attachment link, whose path holds a UUID (#360).
- **What it guarded is small.** A session link opens only for the account that owns the session, and a bare UUID names nothing on its own.
- **The owner chose it** (in chat, 2026-10-23): remove `id/session` entirely.

## What stays

The scan refuses a hidden character and the exact value of a live environment secret. The rest of what it once refused is gone too ([ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md), [ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)).

## The risk

A session id or session link now reaches a post with no check.

## How this was decided

- **2026-12-24.** PACT-409: the page names the two refusals the scan has left.
