# Agent and rule changes are proved by review, not by probe

A change to an agent or a rule is proved by review and by use. It never needs a planted probe, a session run with a planted case to see whether the rule changes what the model does. No lens has a set of practice cases to rerun.

- **Depth is the owner's dial.** The owner may ask by name for a probe, a security pair read or a closer look on any change. How a probe runs is in [the evals' README](../../evals/README.md#probes): its expected result is posted first, it runs in a fresh interactive session, it counts as a pass only once it has been seen to fail, and every run is recorded word for word.
- **The gate's code is different.** Each family of checks a change adds or tightens there still needs a bad case it is seen to catch.
- **An eval round is evidence, and not a probe** ([ADR 0119](0119-the-eval-generator-is-a-tool-the-owner-runs.md), [ADR 0136](0136-an-eval-round-is-evidence-the-owner-weighs.md)).

## Why

- **The probes mostly tested themselves.** About 45 probe and practice runs in two weeks, most in sessions the owner started by hand, caught three real defects. Each was in a lens's own practice cases or wording, none in the work under review. Only one probe showed that a rule changes behaviour.
- **The reviews found the real holes.** Gaps in a home-path guard (#161), a settings change that widened access (#162), a tampered rule the install's check missed (#110) and a mix-up of who pushed a pull request with who opened it (#170) were all found by lens reviews on real work.
- **The cost fell on the owner.** Each change that owed a probe took at least one session the owner started, plus the fixtures to keep in step.

## The risk

A lens's behaviour is reviewed but not tested: a lens that reads well and behaves badly shows up only in use or in an eval round. The test runner is ordinary test code, with no probe of its own. The threat model accepts both under [Review rests on rules](../threat-model.md#accepted-threat-classes).

## What went

The practice cases, the script that scored them and the container they ran in are deleted. So are the rules for running and scoring them, which ADRs 0015, 0018, 0022 and 0023 held.

One thing stays: the practice sandbox's Docker volume, `pact-sandbox-home`, which kept a Claude sign-in between practice runs. It is on the owner's machine, outside the repo, and the owner chose to keep it (2026-10-10, in chat).

## How this was decided

- **2026-10-10.** Decided in mephistopheles4/the-pact#189, S3 of the spec at revision 3, signed off by the owner in chat, and built in #209. Under the rule it replaced, #189's own changes would each have needed a probe; the owner waived that once, in chat.
- **2026-10-12.** The changes that once owed a probe took the security pair instead, until the owner dropped this repo's own security route ([ADR 0072](0072-this-repo-has-no-security-route-of-its-own.md)).
- **2026-12-23.** PACT-405 rewrote the page to say what holds.
