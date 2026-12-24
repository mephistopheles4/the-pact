# A cost reaches lenses only through Enough

A cost row names no lenses. It holds back the lenses of every quality whose Enough names it. A cost that no Enough names holds back no quality's lenses: it limits the review itself ([ADR 0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md)).

- **One link.** A quality's Enough holds an optional level and the costs it answers to. A cost's reach is read from the Enough cells alone. Scriptorium shows it, and it is never stored in the part.
- **The dry run notes a missing link.** When an edit to the qualities leaves out the Enough column, a `NOTE:` says the shipped costs then limit the review itself.
- **Functional suitability names three lenses:** `behaviour-lens`, `integrity-lens` and `unstated-lens`. A lens on no quality would never be held back.
- **Each lens is handed** the Qualities and Cost limits rows with its inputs.

## Why

- **A limit counterweights the quality it limits.** Linking a cost to anything but the lenses' qualities would not do that.
- **Nothing to keep in step by hand.** The lens list lives in one place, the Qualities table.

## What was weighed

- **A lens list on each cost row.** Not taken: it would have to match the Qualities table, and a mismatch would hold back the wrong lens in silence.

## How this was decided

- **2026-10.** Decided on #278 and #289, on top of the qualities list ([ADR 0068](0068-qualities-a-list-each-lens-checks-against.md)).
- **2026-10-24.** #377 gave a cost no Enough names its meaning, where before it bound nothing and drew a warning.
- **2026-12-23.** PACT-405 rewrote the page to say what holds.
