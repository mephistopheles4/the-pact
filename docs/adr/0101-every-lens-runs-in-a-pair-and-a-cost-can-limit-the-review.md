# In a coding playbook every lens runs in a pair, and a cost can limit the review

Software Delivery offers every lens in its pair, and at most two pairs run in a review round. A cost that no quality's Enough names limits the review itself (#377).

- **No lens is offered alone in Software Delivery.** The builder warns about half a pair on an offer there, and in any coding playbook. A playbook's kind is coding or `general`, which is any other work. A `general` one that isn't the default may offer one lens alone, as Social Media Post offers `reader-lens`. A lens offered alone counts as a pair.
- **A cost no Enough names is counted each review round,** by its Counted as, and its At the limit says what happens then. This holds for a project's own rows in that repo too.
- **Lens pairs is such a cost.** Its limit is 2, and the next pair becomes a trade-off. The pact's text and every preset carry it.
- **What no limit counts or holds back:** the security pair, a lens a repo's own rules require, and the lenses of a skill the owner typed.
- **The dry run notes an unnamed row** in a project's cost limits, with a `NOTE:`, and the install goes ahead.
- **A pair taken at one stage isn't carried to the next.** The later stage offers it again.

## Why

- **The owner caps a review at two pairs a round.** A field test on 2026-10-24 ran seven lenses at Test twice, on a Standard change.
- **A pair keeps its reasoning whole.** Each pair's two questions are read together; a lens alone has no partner to cross.
- **A limit on the review counterweights the review.** A cost on the review as a whole has no quality to name, so naming none means the review itself, with no new field or column to keep in step.
- **The security pair and required lenses sit outside the count,** so the sensitive route's Test stage, which offers three pairs, doesn't break the limit.

## What was weighed

- **A field on each cost row saying what it limits.** Not taken: a fifth column changes every configuration's Cost limits block, and [ADR 0079](0079-a-cost-reaches-lenses-only-through-enough.md) keeps a cost's reach out of the stored part.
- **Writing the cap into the stage tables.** Not taken: the owner chose a cost row.
- **A row for pairs carried over between stages.** Dropped by the owner: the cap already bounds the cost.

## The risks

- **Less coverage at Test.** A finished result gets no sweep for needs nobody wrote down, which also flags work with a new way in from outside and no security review. The sensitive route still brings the security pair on a list match.
- **An unnamed row is easy to write by mistake.** A row meant for a quality's lenses, but named by no Enough, limits the review, with only a note. A project's configuration can narrow the review in its repo this way, short of the lenses no limit holds back. The owner accepted that, and the threat model holds it under [The pact gets loosened](../threat-model.md#accepted-threat-classes).

## How this was decided

- **2026-10-24.** Decided on #377. The owner waived, in chat, the sensitive route and the security pair's read for this change.
- **2026-12-23.** PACT-382: the security pair, required lenses and a typed skill's lenses, which no limit held back before, no longer count toward one either ([ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)). PACT-405 rewrote the page to say what holds.
