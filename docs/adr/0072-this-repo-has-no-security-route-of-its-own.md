# This repo has no security route of its own

Work on this repo takes the pact's tiers, and its sensitive route where the work matches the workflow's sensitive-work list, as work in any project does. The repo keeps no list of changes that always take the security pair.

What a change here needs beyond that is in `AGENTS.md`, "Reviewing a change here":

- **A bad case for each family of checks** that a change adds to the gate's code or tightens. A family is the checks one function or one allow-list makes.
- **A spec change** for deleting or loosening a check, or for changing a built-in default that bounds anything.
- **The QA pair's read** of every change to the gate's tests, at Test. Such a change is never one line.
- **A close read** of the files on its "Read closely" list.

The owner can still ask for the security pair on any change ([ADR 0139](0139-a-change-to-the-default-takes-no-special-route.md)).

A **security-set lens** still has a meaning in the gate's dry run: either lens of the security pair, or a lens that holds a shell or network tools, or guards the sensitive route or the sensitive-work default.

## Why

- **The sensitive route already comes from the workflow.** The pact's sensitive-work default flags auth, crypto and data migrations, recommends the route, and offers the security pair once more at Test. A second, repo-only list ran the pair on changes the workflow didn't see as sensitive, at a cost the owner no longer wanted.
- **The gate checks install mechanics only,** and the pact is vetted like a skill ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)). A route built to defend the gate's text checks outlived them.

## What was weighed

- **Keeping the route for the gate's code only.** Not taken: the owner wants no repo route; the bad-case rule and the close read keep what mattered most.

## How this was decided

- **#262,** the owner's decision in chat, after the end-of-PR review.
- **2026-12-23.** PACT-403: a bad case is owed per family of checks, not per check. The protected set and the cloud copy, which the page kept rules for, are gone, and "secrets" and "input validation" are no longer on the sensitive-work list.
