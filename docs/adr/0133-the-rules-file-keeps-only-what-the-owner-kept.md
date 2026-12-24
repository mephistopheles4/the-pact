# The rules file keeps only what the owner kept

The rules file was cut to what the owner chose to keep, and later additions are held to [ADR 0129](0129-the-pact-keeps-only-what-no-other-guardrail-covers.md). Most how-to lives where it is used, not in the file every session loads: posting rules in `~/.pact/posting.md`, the cleaner's steps in its own `show` output. A tool that is on gets one bullet, with what a session needs before it reaches the tool. [ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md) says how the rest is loaded.

**Nudge once is a line under the moves, not a fifth move.** The moves are the owner's practices, and the first two also say what both sides do ([ADR 0181](0181-judgment-comes-from-both-sides-in-the-first-two-moves.md)). A nudge is the agent's alone.

## Why

The owner's words: "i feel like deleting most of it to be honest, way too many rules". On a rule that a declined review had to be typed in the working session's own chat: "i dont think its intended to be so granular, we agree on it and move on".

## Considered options

- **Render the posting rules, to leave the poster's part out when the poster is off.** Rejected: that file installs as a byte copy, and rendering it changes the installer. The rules file's one line is the switch, and the poster paragraph applies only when that line is there.

## Consequences

- **A session fooled into believing the owner declined a review can drop that review.** No rule asks where a decline was said.
- **Some behaviour has no rule,** such as finishing a build with the reviews, or saying that the model doesn't fit the work.
- **An install with an edited part keeps its own text** until its builder file changes. A hand-written replacement of the moves loses Nudge once, unless it carries the line.

## How this was decided

- **2026-11-03.** #464 T4: the owner's list 1. The security pair read the change, and the owner skipped the spec pair.
- **2026-12-23.** PACT-404: the page still listed lines such as "Always mine" as kept. They have gone since, or moved.
