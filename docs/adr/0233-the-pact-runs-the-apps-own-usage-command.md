# The pact runs the apps' own usage command

PACT-364. Replaces part of [ADR 0211](0211-usage-figures-come-from-the-harness-and-only-inform.md): that the hook uses only what a harness hands it, and that no network call is made for the figures. The rest of ADR 0211 holds. How it works today is in [The usage hook](../install.md#the-usage-hook).

## Decision

- **When Claude Code's or Antigravity's figures are old, the usage hook starts the app's own usage command in the background:** `claude -p /usage` or `agy usage --json`. The hook doesn't wait for it.
- **Old means over 30 minutes, or over 5 once a figure is past 80%.** All sessions share one check for each app.
- **The pact itself still contacts no service and touches no sign-in.** The app does both, as when its owner types the command.
- **An answer without figures writes nothing.** The session then gets the one-time message that the pact can't see its usage.

## Why

Neither desktop app runs a status line, and that was the only place the figures came from, so the pause never worked there. The owner, on 2026-12-23, on the old limit: "Wait, you're saying that we're preventing the pact from using built in commands that are completely thrusted by the harness?", and, asked whether the pact may run an app's own usage command, "Yeah, of course." On the pace: "Yeah, that pace sounds good. Let's go for that, please."

## What was weighed

- **A mod for Claude Code that reads the figures inside the app** (pull request 997). It worked on all three systems. The owner turned it down: the pact should run nothing of its own inside Claude Code.
- **Reading the file Grimoire writes.** Turned down by the owner: it works only for people who have Grimoire.
- **Reading the command's text.** Claude Code gives a structured report beside its text since 2.1.273, so the hook reads that, and a change of wording can't become a wrong figure.

## What it costs

- **The pact now starts a program by itself.** The [threat model](../threat-model.md#code-that-runs) names what holds it and what is accepted.
- Up to 80%, a figure can be half an hour old, so a very fast burn can pass a line between two checks.
- Antigravity's app brings no `agy`, so with the app alone the pact still can't see usage there.
