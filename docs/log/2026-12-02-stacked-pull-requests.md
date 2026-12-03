# 2026-12-02: sessions link, read and merge a stack of pull requests (`PACT-157`)

A session can now link, read and merge a GitHub stack as the agent app, with each merge pinned to a reviewed head.

- **The guard:** `pact/guard/guard.mjs` lets `gh stack view` and `gh stack` help through. Every `gh stack` write stays refused, whatever repo it names, and the refusal says how to link and where the merge is written down.
- **The instructions:** `pact/review.md`, Posting, gains "Stacked pull requests". GitHub refuses `gh pr merge` on a stacked pull request, so the merge goes through its asynchronous merge call, pinned by `sha`.
- **The wrapper:** `pact/tools/gh-app.mjs` doesn't change. `stack link` and `api` already pass through it, and both were tried on a throwaway stack.
- **The trade-off:** the pinned merge is an instruction, not a new wrapper mode, which keeps new code out of the tool that holds the app's key. If sessions get the merge wrong in practice, the mode is the next step.
- **Not measured:** whether an approval survives GitHub's rebase, the asynchronous merge on a base with required checks, `stack unstack` as the app, and a session's push over GitHub's rebase.
- **Regenerated outputs:** `builder/scriptorium.html` and `cloud-sessions/`. After the merge, the owner installs from the dry run and pastes the updated `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field.

**Rolling back:** revert the merge, rerun `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, reinstall from the dry run, and paste the reverted wrapper into the cloud environment's setup field.

## Record

- Issue: `PACT-157`
- Plan, revision 2: the document attached to `PACT-157`, with the measurements in S2
- Spec round 1 (`executability-lens`, `unstated-lens`) and the Test record: comments on `PACT-157`
