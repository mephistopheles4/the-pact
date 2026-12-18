# One Claude workflow, run on request and signed in by federation

Superseded by [ADR 0213](0213-the-claude-workflow-is-retired.md) (2026-12-18): the Claude workflow is retired.

PACT-101 and PACT-113. This gathers the reasons and the rejected options of [spec 0006](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0006-claude-workflows-wif.md), which the repo no longer holds (PACT-269).

## Decision

- **`claude.yml` is the only workflow that runs Claude,** and only when someone allowed asks.
- **No key is in the repo.** GitHub's identity token is traded for a short-lived Anthropic one.
- **Claude's own GitHub app writes.** What holds a run is who may start it, and its caps.

## Why

The owner: "Claude is already an app, shouldn't complicate this." An automatic review ran on every push before this, cost money each time and posted nothing.

## What was weighed

- **A stored API key.** Not taken: each run trades GitHub's token for a short-lived one, so the repo needs no key.
- **A review on every push.** Not taken: it cost money on each run and posted nothing.
- **A runner behind an egress firewall, `dontAsk` with exact tool lists and deny rules, a narrower app of the owner's, and CODEOWNERS.** Dropped at the owner's word: the action works without any of them.
- **Keeping transcripts.** Not taken: the repo is public.

## What it costs

A run that outside text steers can do what the Claude app can, a merge on `main` included, and can leak its tokens. The owner accepted both.
