# Tracker authors are read through REST where GraphQL is refused, and the login is announced

This page covers two parts of this repo's tracker rule, "Whose text counts" in [`docs/agents/issue-tracker.md`](../agents/issue-tracker.md#whose-text-counts). The rule is about pull requests, because the issues are on Linear ([ADR 0062](0062-this-repo-keeps-its-own-tracker-rule.md)).

- **The login is announced, not confirmed,** in every session with `GH_TOKEN` or `GITHUB_TOKEN` set, local or cloud. The session states the login `gh api user --jq .login` returns, and the GitHub MCP tools' login if it posts through them, in its first chat message, and goes on. If the two differ it stops and asks; if the owner objects, it stops reading and posting on pull requests and treats what it read as data. Until the owner answers, the announced login stays open in every hand-off.
- **Where GraphQL is refused,** as in a cloud thread, author reads go through a checker in code: `gates/tracker-authors.mts` and its core, run as they stand on `main`. It reads the pull request through REST, page by page, with fail-closed stops, and prints one record per item and a SUMMARY line, the only place a verdict is taken from. Local sessions keep the GraphQL reads, which can see editors.

## Why

- **The cloud proxy refuses GraphQL** (HTTP 403), and `gh pr view` and `gh pr list` use it underneath, so without the checker every author read fails in a cloud thread and nothing on a pull request counts there (#188). REST works for every path the checker needs. `--paginate` follows links the proxy refuses, so lists are read with explicit page numbers.
- **The owner's decisions, in chat on 2026-10-18:** reads through the GitHub MCP tools are data, since they carry no hidden flag and list no label events (D1); REST only where GraphQL is refused (D2); the checker meets ASVS 5.0 V8 (D3); the decision runs in code with fixture tests, so each check is seen to catch its bad case (D4). Confirming the login in chat added friction, so it is announced instead, in every session with a token.
- **REST shows no editor,** so the checker is stricter than the GraphQL reads: an edited comment never counts, and a PR or review body never counts. A session corrects its own comment by posting a new one.
- **No check that the login is the owner's.** The owner removed it at Design review: a check against a fixed login can't prove the token is the owner's own, and a session run with another account's token would take that account as the owner. The owner accepts that risk; the announcement is the only safeguard.

## What else holds

- **The checker is not part of the install gate.** The install gate checks install mechanics only ([ADR 0069](0069-the-pact-is-vetted-like-a-skill.md)). The checker sits in `gates/` because its checks are code with bad cases, as the gate's are; the install stages it with the rest of `gates/` and never runs it.
- **Outsiders' code.** Under REST, as under GraphQL, a PR is insiders' code only when the owner's account opened it from this repo and every commit's author and committer is the owner's. While an agent app is pinned, the app counts too, matched by its bot id and never by login, name or email ([agent apps](../agents/agent-apps.md#insiders-code)). Commits made in cloud threads show `claude`, so such a PR stays outsiders' code. The checker's SUMMARY names an insiders' PR with the head commit it judged, and that is the commit a session checks out (the owner's word at the Test review). A commit is credited by its email, not a signature, which the owner accepts.
- **Everything else in "Whose text counts":** the "Owner decision, from chat" mark, quoted blocks, restated text, hidden comments summarised, and a failed or empty read counting for nothing. Any checker exit other than 0, or a missing `RESULT: pass`, is a failed read.

## What was weighed

- **A REST form inside the doc, as shell or PowerShell.** Not taken: each check would be prose a session follows by hand, with no bad case seen to fail.
- **The GitHub MCP tools as the read.** Not taken (D1): they carry no hidden flag and list no label events.
- **Checking the token's login against `mephistopheles4`.** Removed by the owner, as above.
- **Requiring signed commits for insiders' code.** Not taken (the owner, at the Test review): the owner's commits are unsigned, so every PR of theirs would read as outsiders' code.
- **Dropping the 100-review cap.** Not taken: a review flood can block a PR's read for good, but the read fails safe, and the cap needs no spec change.
- **A review's or review comment's hidden flag.** REST carries none, so the checker gives `null`, and the doc says to summarise any record whose `hidden` isn't `false` (the owner's choice at Build for review comments, 2026-10-18; reviews follow it after the Test review).

## How this was decided

- **2026-10-18.** #183, T2, on the owner's decisions in chat (D1 to D4 above). Until then, nothing counted until the owner confirmed the login.
- **2026-12-23.** PACT-413: this repo's tracker is Linear, so this is about pull requests.
- **2026-12-23.** PACT-408: the page takes in the pinned agent app, and drops a threat-model entry number that is gone.
- **2026-12-24.** PACT-414: the checker reads pull requests only. Its mode for GitHub issues is gone, with the label records only that mode made: no guide used it, and it still marked GitHub issue text as the owner's.
