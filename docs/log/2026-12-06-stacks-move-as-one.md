# 2026-12-06: a stack of pull requests moves as one in the tracker (`PACT-190`)

The lower pull requests of one stack went ready, and their items to In Review, while the top one was still in Test; the bottom one then merged by itself. The rules already said to merge a stack at once, but nothing tied the ready marks or the tracker states to the stack.

- **A new section, Stacked pull requests,** in `docs/agents/issue-tracker.md`: every pull request in a stack stays a draft until all are through Test, then all go ready together; their items move to review together, and to done together when the stack merges. It is written for Linear and for GitHub issues alike, so other repos' tracker docs can take it word for word.
- **`pact/review.md`**, Stacked pull requests, gains the same rule as "Ready as one", and `docs/agents/parallel-sessions.md` points at the new section.

## Record

- Issue: `PACT-190`; its plan and Test record are comments on it.
