# The pact runs the apps' own usage command

PACT-364. It goes with [ADR 0211](0211-usage-figures-come-from-the-harness-and-only-inform.md), which says where the figures come from and what the hook does with them. How it works today is in [The usage hook](../install.md#the-usage-hook).

## Decision

- **When Claude Code's or Antigravity's figures are old, the usage hook starts the app's own usage command in the background:** `claude -p /usage` or `agy usage --json`. The hook doesn't wait for it.
- **Old means over 30 minutes, or over 5 once the 5-hour figure is past 80%.** The weekly figure never changes the pace. All sessions share one check for each app.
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
- While the 5-hour figure is at 80% or less, the figures can be half an hour old. So the pact can notice up to half an hour late that a line was passed, the weekly one included.
- Antigravity's app brings no `agy`, so with the app alone the pact still can't see usage there.

## How this was decided

- **2026-12-23.** The weekly figure no longer speeds the checks up. Past 80% it stays there until the week resets, so it could mean checks every 5 minutes for days, and it moves slowly. The owner, asked whether only the 5-hour limit should: "yeah, that should be how it works."
