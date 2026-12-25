# Review rounds stop at two a stage

The Cost limits carry a Review rounds row: at most two rounds at one stage, a spec or Test, with follow-ups included, and the second declared final. Past the limit, a new low is noted in the review's record or filed, a new medium becomes a trade-off, and a high security finding is an offer to reopen the stage. The pact's text and every preset carry the row.

## How it is read

The row is in the work file. `pact/review.md` says how to count, under [A stage's rounds](../../pact/review.md#handling-the-reports).

- **A count bounds rounds, never lenses.** It limits how many rounds run, not which lenses run in one.
- **A read the limit would hold back still runs.** If the security pair, a repo's required lenses or a typed skill's lenses would read anything after a stage's final round, that read runs as a further read, outside the count, with the Guards' "Work that won't converge" as its brake. The stage closes, and nothing is accepted or merged, only once every further read has reported.
- **Reopening is a checkpoint, once per stage.** The count starts again, with the security pair in its next round. After that it is work that won't converge. An open high security finding blocks acceptance.
- **The security bar holds at any severity.** A security or `security?` finding past the limit keeps it.
- **A rerun is not a new round.** A lens that errors, returns no report or comes back inconclusive runs again inside its round, and every report it returned stays in the record. A report the poster refused is never rerun. It stays local, and its findings still count.
- **A ticket cut from an approved spec gets no spec round of its own.** A ticket that changes the spec gets its own rounds.
- **The round's title line** marks `, reopened` and `, final`, and a further read has a title of its own. Nothing in the gate or the poster parses it.

## Why

On 2026-10-27 a lead ran six sensitive-route tickets at once and counted about 115 lens runs in a day. Early rounds found real defects. Rounds after the second closing read mostly found lows in text the previous fix had just written, and each security finding in them reached the owner, about fifteen in the day. The only brake was the guard on work that won't converge, which fires after the fact.

The guard and the row overlap at two by design. The guard is a judgment over any loop; the row is a count over review rounds, and routes findings.

## What was weighed

- **Separate limits for a spec and for Test.** Not taken: the owner asked for one limit for both.
- **Putting how to count in the row.** Not taken: the row was the owner's own, taken word for word, and the rules file had no room.
- **Holding back the security pair past the limit.** Not taken: no cost holds back the security pair, a repo's required lenses or a typed skill's lenses ([ADR 0101](0101-every-lens-runs-in-a-pair-and-a-cost-can-limit-the-review.md)).
- **Reopening a stage by itself on a high security finding.** Tried first, and dropped: it ran the security pair again unasked ([ADR 0065](0065-lenses-are-offers-and-the-sensitive-route-is-recommended.md)).

## How this was decided

- **2026-10-27 on.** Decided on #431. The row was the owner's. How to read it, and three findings from the last reads accepted with nothing built, were picks of the session that held the goal, not the owner's words.
- **2026-12-01.** PACT-148 made reopening an offer.
- **2026-12-23.** PACT-382 made it a checkpoint, once per stage ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)). PACT-405 rewrote the page to say what holds.
- **2026-12-24.** PACT-463: the row counts follow-ups and no longer names closing reads, which left the review procedure on 2026-11-02 (`63235ce8`).
