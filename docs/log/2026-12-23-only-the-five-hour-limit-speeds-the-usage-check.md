# Only the five-hour limit speeds the usage check up

PACT-364. The background usage check ran every 5 minutes once either limit was past 80%. The weekly one stays past 80% until the week resets, so that could last for days.

- **The usage hook** (`pact/hooks/usage-pause.mjs`) now checks every 5 minutes only while the 5-hour figure is past 80%, and every 30 otherwise: [ADR 0233](../adr/0233-the-pact-runs-the-apps-own-usage-command.md). Both limits still count for the pause itself.
- **Tests.** The pace test in `usage-hook.test.mjs` now has a weekly figure of 99% that must not speed the checks up.

## Record

- PACT-364: the owner's decision of 2026-12-24 (UTC) and the Test round.
