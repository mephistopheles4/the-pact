# augur checks old comments and limits

PACT-400. The owner said agents follow comments as rules and the comments go stale, so each one has to earn its place; they aren't banned. `/pact:augur` looked only for mistakes that repeat, so a single stale comment, or a limit nobody could explain, never came up.

- **What a run lists now.** Under "Subtractions first": comments that act as rules, and limits in decision records, that no longer hold, give no reason or are broken by the code. Each gets delete, fix the code, or both. augur still changes nothing.
- **What stays.** A comment whose reason the code can't show and still holds, and anything a test or the threat model relies on, unless the code breaks it. When unsure, the run says keep and lists its doubt.
- **Where it looks.** Files changed in the span, plus one area it names. The report names the area, so the next run takes another. When that is too much for one run, it takes the latest changes first and says what it left out. An old comment in an area no run has named yet waits.
- **Plan items.** These findings are never among the two a run may file; the report lists them, one line each, for the owner to pick from.
- **What went.** Two lines of augur's text that repeated rules stated elsewhere in it.

## Record

- PACT-400: the owner's decision, the plan, the planted cases shown by hand and the review round.
