# Lens findings carry their state against the base

Every lens run is handed the base, the commit the work started from, and each finding says how it stands against it: `new`, `updated` or `unchanged`, and on a follow-up `absent` (#336). The rule lives in `pact/review.md` and its report template; no lens file holds it.

## What holds

- **The base.** Each lens gets it by its short hash, with the request, and a diff is taken from it.
- **A follow-up** is dispatched fresh and alone, like any run. It also gets the diff since the last round and the findings the lens raised then, numbered `E1`, `E2` and on. One that no longer holds is `absent`.
- **The verdict.** Blocking when a finding is high and `new` or `updated`, or high and a security or `security?` finding.
- **The table.** A Finding cell in the Lens dispositions table starts with its state word, except a `skipped` row's. No tool checks it ([ADR 0177](0177-the-poster-keeps-its-controls-and-drops-accident-checks.md)).
- **`noted`** is a Disposition word for a finding kept as a note, which never blocks.

## Why

- **Each round was judged as if it were the first.** In #183 T2 a round-2 lens raised a path it had rated low in round 1 again as a fresh medium, with no link to round 1, and the real news, that the revision made the path easier, was lost. Another said it couldn't compare with earlier rounds, which it wasn't handed.
- **The owner's decisions, in chat on 2026-10-18:** the baseline is the state before the work, not the previous round; and it applies to all lenses and lives in the review procedure.
- **A lead word, not a column.** A word inside the Finding cell keeps the table's fixed header.

## What was weighed

- **A `State` column.** Not taken, as above.
- **Notes outside the table.** Not taken: every finding's fate stays in one table.
- **Handing a follow-up the whole last table.** Not taken: other rows carry another lens's headlines, which "fresh and alone" keeps out.

## How this was decided

- **2026-10-18.** #336, spec revision 3, signed off by the owner, and amended four times on the owner's word the same day.
- **2026-12-24.** PACT-409: the page says what `pact/review.md` holds. The base line's checks, restarts, full passes, the sorting rules by state and "taken earlier" went with the shorter review procedure, whose text the owner approved on [#464](https://github.com/mephistopheles4/the-pact/issues/464) (T2, `63235ce8`, 2026-11-02). No finding is held back from the record for being an open security path ([ADR 0160](0160-linear-counts-as-the-owners-private-record.md)), and the poster's table check went with ADR 0177.
