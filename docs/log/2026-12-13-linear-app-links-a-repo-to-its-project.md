# linear-app links a repo to its Linear project

**2026-12-13**

PACT-274, Quick, on the owner's word in chat, 2026-12-13.

A repo's Linear rules held in a local session only with a pair in `~/.pact/linear.json`, and nothing made that file, said it was missing or gave its format. `linear-app link`, run in the repo, now writes it: it reads the repo from `origin` and asks Linear's API, with a stored token, for the workspace and its projects. `setup` names it as the next step, and `status` and `guide` say whether the repo is linked. The tracker rule has a session with no pair say so once and offer to run it.

The switch itself stays, since not everyone who works in a repo uses Linear. `link` can name only the workspace the stored token belongs to, and replaces a different pair only with `--replace`, after saying what would be lost.

The gate's one change is the install's warning for `linear-app`, which now names this read.

**Rolling back:** revert the PR and reinstall through the dry run. A `linear.json` that `link` wrote keeps working.

## Record

- PACT-274, with both Test rounds
- https://github.com/mephistopheles4/the-pact/pull/860
