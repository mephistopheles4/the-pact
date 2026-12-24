# 2026-12-24: Every ticket a pull request finishes closes at its merge (PACT-428)

Pull request 1013 finished four tickets, and Linear closed only the one in its title. Other tickets closed too early, because the title alone closes a ticket that has more pull requests to come. Now the body says which tickets the pull request closes and which stay open, and `pr-title` refuses a ready pull request that leaves one out.

- **Where it lives:** the two lines and the rule are in the [tracker guide](../agents/issue-tracker.md#linear), the closing line is in the pull request template, and the check is in `.github/scripts/check-pr-title.mjs`. Nothing in `pact/` changed, since people use other trackers.
- **What counts as worked on:** a ticket in the title, or in the scope of a commit subject. Over the last 70 merged pull requests, that names tickets beyond the title's on two: 1013, with its three forgotten tickets, and 989, which carried another pull request's commits. Counting every ticket in a commit subject would have added three false alarms, and counting the body about 20.
- **Why "Part of":** Linear closes a ticket named in the title unless the body links it with a word that doesn't close, such as "Part of". Pull request 1028 closed PACT-210 that way with six more to come.
- **A ticket is Done when its work merges.** A real try that is left gets its own small ticket, so nobody reopens the first one.
- **What it doesn't do:** it can't tell a wrong "Closes" from a right one, and it doesn't judge a reason. The person merging does.
- **Exempt:** drafts, the release pull request and Dependabot's, as for the lens block.
- **When it starts:** `pr-title` runs the base commit's script, so an open pull request keeps the old check until its branch takes in `main`.
- **To undo it:** revert it, with the lens block and the ticket line in the revert's own body.

## Record

- `PACT-428`: the plan, the lead's approval, the review round and the Test record.
