# Lenses are offers, and the sensitive route is recommended

No lens runs by default. A session offers each lens with a one-line reason. Sensitive work isn't forced onto the thorough route: a session that sees it says which label it matches and why in its tier proposal, and recommends the sensitive route.

A lens offer and the tier are checkpoints: the session takes the pick it would recommend, logs it and goes on, and the owner or the session's lead weighs in after ([ADR 0165](0165-every-checkpoint-is-one-kind.md), [ADR 0225](0225-rules-load-by-situation-and-a-session-follows-its-lead.md)).

## The offers

The offers paragraph sits in the work file's Lenses section, outside every part a configuration can edit. It says:

- a lens comes with a one-line reason;
- on a change of about one line that matches nothing sensitive, a session may skip lenses, and says so;
- a repo's own required lenses hold;
- a skill the owner typed in the session may run its own lenses unasked. That never lifts the sensitive flag, the Guards or the read before posting.

The pact's text names no permission mode: leading work on autopilot is a skill's job.

Which lenses are offered at which stage is in each playbook's stage table. The review procedure says how a lens runs, not whether.

## The sensitive route

- **The list is auth, crypto and data migrations,** each read literally, as direct work on that surface. A person or a project can add labels, and a project can't take one away. The list stands above the stage table of each playbook that has the route ([ADR 0222](0222-the-sensitive-work-list-lives-in-the-workflow-files.md)).
- **Only a label match counts.** A session never widens the list by its own judgment, and a lens never raises the route from its own reading.
- **The route,** in Software Delivery, is the thorough tier, with the security pair on the spec and on the diff. The other playbooks' tables say what it is there.
- **One later offer.** When the work matches and the route wasn't taken, the security pair is offered once more: at Test in Software Delivery, at Polish & Check in Social Media Post, at Check in Website and at Draft in Article. That also catches a match the session missed in the tier proposal.
- **A high security finding is an offer to reopen the stage** ([ADR 0147](0147-review-rounds-stop-at-two-a-stage.md)).

## Security findings in any review

On the sensitive route or off it, a session takes its pick and goes on. It doesn't mark the pick `auto`, meaning settled on its own recommendation, in the [Lens dispositions](../../pact/review.md#lens-dispositions) table for a high or medium security finding, a change to a boundary or a control, or a pick that leaves an attack path open. A pick that leaves a path open is marked for the owner's call.

## Why

- **The owner wanted offers,** not a fixed sequence a session runs.
- **Forcing the route frustrates, and dropping it lets changes slip.** Claude classifies sensitive work badly, so forcing the thorough route on every match held up people who wanted the work to run on. With no route, sensitive changes slip through. So the flag rides on a decision that is made anyway, the tier, with one later offer behind it.
- **The list is narrow because the wider one misfired.** With secrets, input validation and "otherwise sensitive" on it, local, single-user work set off the whole route. The side taken is fewer false alarms over breadth.
- **"Published" is not a label,** by the owner's choice of 2026-10-10 (#189). Nothing defined it: in a public repo every push and comment is published, so it read as every change, and the route was either forced on all work or ignored. What guards a publish is the read for secrets and personal details before a post or a push.

## The risks

A sensitive change can run with no security read:

- when the session or the owner declines the route and the later offer;
- when the work is sensitive in a way the list doesn't name. Work on secrets, input validation or personal data gets no flag and no later offer, and work that publishes can run at any tier.

What covers them: the list, the flag a match obliges, the later offer, a repo's own required lenses, and a typed skill never lifting the flag. The [threat model](../threat-model.md#accepted-threat-classes) accepts the rest under **Review rests on rules** and **A session takes checkpoints alone**.

## What was weighed

- **Always forcing the route on a match.** Not taken, for the reason above.
- **No later offer.** Not taken: a declined or missed match would then have no second look.
- **`auth` read as "authentication and authorization".** Not taken: it pulled a session's own process rules into the list.
- **Reopening a stage by itself on a high finding.** Not taken: it ran the security pair again unasked.
- **Every security finding to the owner, whatever its severity.** Not taken: local, low findings whose path was closed still waited on the owner.

## How this was decided

- **2026-10-11 and 2026-10-12.** Decided in mephistopheles4/the-pact#262: lenses as offers, no permission mode named in the pact, and the recommended route with one later offer (option B). The list then held secrets and input validation too, and a session could judge work sensitive otherwise. The owner accepted, with the later offer limited to list matches, that personal data off the list gets none.
- **2026-12-01.** PACT-148 narrowed the list and made a label match the only trigger. Its reasons were in [spec 0019](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0019-narrow-sensitive-route.md), which the repo no longer holds.
- **2026-12-05.** PACT-182 moved the route's build to the executor model at medium ([log](../log/2026-12-05-sensitive-route-builds-on-executor.md)).
- **2026-12-22 and 2026-12-23.** The list moved to the workflow files, and an unanswered offer is no longer repeated in each hand-off (PACT-374). A lead's answer settles an offer (PACT-382).
- **2026-12-23.** PACT-402 moved why "published" is not on the list here from ADR 0050, which is deleted. PACT-405 rewrote the page to say what holds.
- **2026-12-30.** Article joined the shipped playbooks, with its later offer at Draft (PACT-513).
