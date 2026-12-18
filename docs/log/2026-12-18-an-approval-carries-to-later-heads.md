# An approval carries to later heads

PACT-285. The stacked-merge rule in `pact/review.md` held a review only while a rebased pull request's diff was unchanged, so a session asked again for an approval the owner had already given. The line is gone: the owner's approval carries to the new heads, and the merge waits only for their checks.

- `docs/rule-reasons.md`'s Stacked pull requests row carries the reason; `builder/scriptorium.html` is rebuilt.

## Record

- Issue: `PACT-285`
- Test round 1 (`conventions-lens`, `reader-lens`) and its dispositions: a comment on `PACT-285`
