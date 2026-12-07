# Spec: the cleaner takes a removed worktree's session off the list

Status: approved by the lead (decision 131), on draft 2 with one revision:
E1 moves to Test as the lead's run (S11). PACT-36. A delta on the cleaner
([`docs/cleaner.md`](../cleaner.md)): every keep, tag, override and refusal
stays as it is; after a worktree is removed, the cleaner also takes the
background session that ran in it off Claude Code's session list. It builds
on [0025](0025-cleaner-package-links.md) (PACT-170), on `main` as `cb9c94aa`.
The spec counts once it is on `main`.

- **Business driver:** the owner's ask: after a cleanup, the finished sessions
  should not still show, and the cleaner should do it "without having to
  confirm five million times". One show, one answer, for worktree and session
  together. Where nothing else decides, take the option cheaper to reverse.
- **Trade-off: fewer confirmations against a command that deletes a
  worktree.** `claude rm` deletes the session's worktree with whatever is left
  in it. The cleaner runs it itself, as it already runs `claude stop`, but
  only after git has removed the worktree and the folder is checked gone
  (S3), so there is nothing left for it to delete. The pact's deny rule on a
  session's direct `claude rm` is PACT-177's, which removes it; this spec
  neither relies on it nor changes it.
- **Trade-off: a sure match against archiving every session.** A session is
  taken off the list only when its own record names the removed folder
  exactly (S2). Any doubt leaves it on the list and names it back. Cost: a
  cleanup can leave a few sessions to take off by hand.
- **Trade-off: a stable result line against a new count in it.** The `RESULT:`
  line and the exit codes stay as they are. Sessions get their own line above
  it (S4), so nothing that reads the last line changes.

<!-- toc -->

- [S1 What "archive" means here](#s1-what-archive-means-here)
- [S2 Matching a session to a worktree](#s2-matching-a-session-to-a-worktree)
- [S3 Taking it off the list](#s3-taking-it-off-the-list)
- [S4 What show and remove print](#s4-what-show-and-remove-print)
- [S5 Docs, threat model and install](#s5-docs-threat-model-and-install)
- [S6 Tests](#s6-tests)
- [S7 Acceptance claims](#s7-acceptance-claims)
- [S8 Route and boundaries](#s8-route-and-boundaries)
- [S9 Rollback](#s9-rollback)
- [S10 Left open](#s10-left-open)
- [S11 E1, at Test, and who runs it](#s11-e1-at-test-and-who-runs-it)

<!-- /toc -->

## S1 What "archive" means here

Here, to archive a session is to take it off Claude Code's session list with
`claude rm`.

1. **A background session has no Desktop record of its own.** Desktop's
   sidebar shows `claude --bg` sessions from the same list `claude agents`
   shows. Measured on the owner's machine, 2026-12-05: none of 29 background
   sessions had a record in Desktop's own session store. Taking a session off
   that list takes it out of both.
2. **`claude rm <id>` takes a background session off the list** and keeps its
   conversation: `claude --resume` lists it, and `claude --bg --resume <id>`
   continues it in the background (Claude Code 2.1.337's help). That is the
   undo, so the removal keeps its checkpoint weight and nothing new becomes
   unrecoverable.
3. **Sessions Desktop started itself** (records in Desktop's own store, not
   `claude --bg`) are out of scope. The cleaner doesn't read or write
   Desktop's store, which is the app's private state and changes while it runs
   (S10.1).

## S2 Matching a session to a worktree

1. **The source.** Claude Code keeps one folder per background session,
   `~/.claude/jobs/<short>/`, whose `state.json` records the worktree it made:
   `worktreePath` and `worktreeBranch`, with `sessionId`, `daemonShort` and
   `template`. Measured: all 29 job folders on the owner's machine carry
   `worktreePath`. The format is Claude Code's, undocumented, so every read
   below fails toward "leave it on the list".
2. **The read.** The cleaner lists `~/.claude/jobs/` with the same link-safe
   walk it uses for `~/.claude/sessions/`: a jobs folder, job folder or
   `state.json` that is a link or not a plain folder or file, or a
   `state.json` over 64 KiB, is skipped and counts as "the session list could
   not be read" for every worktree. The rest of the run goes on: the jobs
   read never makes the run unavailable. What it read is part of each tag
   (S2.6), so a read that differs between `show` and `remove` leaves that
   worktree as changed.
3. **A job matches a worktree** at read time, while the folder is still
   there, in `show` and in `remove`'s fresh read before any removal. The match
   is carried in the item to S3; nothing is matched again after the removal.
   A job matches when, read with no git run:
   - the folder name is 8 hex digits and equals `daemonShort`;
   - `template` is `bg`;
   - `sessionId` is a string that starts with the folder name;
   - `worktreePath` names the worktree folder, compared as the cleaner
     compares a session's `cwd` (as written and by real path, with the same
     limits on links and shares); and
   - `worktreeBranch`, when present, is the worktree's branch.
4. **A sure match** is exactly one matching job for the worktree. None leaves
   nothing to do and prints nothing. Two or more leave every one of them on
   the list: "more than one session names it".
5. **A finished session** (cleaner.md, A finished session) already gives a
   `jobId`. When it is present, the match must be that same job; any other
   result is "the session records disagree", and the session stays on the
   list. The worktree's own removal goes on as before.
6. **The tag covers the match:** the job's short id and its `sessionId`, so a
   session that appears, goes or changes between `show` and `remove` reads as
   changed and leaves the worktree, as any other changed fact does.
7. **A session whose worktree is already gone** (an earlier cleanup, or a
   removal by hand) gets its own block in `show`, so the backlog clears in the
   same one answer. A job is such an orphan when it passes S2.3's first three
   checks, its `worktreePath`, as written, is `<main>/.claude/worktrees/<name>`
   for this repository's main folder (normalised as the cleaner normalises
   any path, `..` segments folded; never through a link), `<name>` passes the cleaner's folder-name
   rule, nothing exists at that path (checked without following a link), and
   git's worktree list holds no entry for it. The block names the folder name
   and says `its worktree is gone; remove takes its session off the list; its
   conversation stays in claude --resume`, and ends with a tag over the short
   id, `sessionId` and folder name. The state is not in the tag: `remove`
   reads it (S3.2), so `claude agents` runs once per `remove` (C9a) and
   never in `show`. With no claude found, the block says its session stays
   and has no tag. A block whose job's branch git still lists (S3.3, read
   in `show` too, so `show` and `remove` agree) says its session stays, `its
   branch is still there`, and has no tag. The block carries the repository's
   main folder, so `remove` can check the branch when `--worktree` names only
   gone worktrees. `--worktree`
   narrows these blocks by folder name as it does any other.

## S3 Taking it off the list

1. **Only after the removal.** A worktree's session is taken off only when
   git's removal exited 0 and the folder is gone (the same condition
   `branch -d` waits for), after `branch -d` has run. A worktree that is left,
   for any reason, leaves its session on the list. An orphan (S2.7) has no
   removal: its session goes when its fresh tag is in `--yes`, through S3.2
   to S3.5 like any other.
2. **The live check.** The cleaner runs `claude agents --json --all` (claude
   by its absolute path, no shell, 30 s) once per `remove`, after the last
   removal and before the first `claude rm`, and only when some session may
   go; never in `show`. It finds the entry whose `id` is the job's short id and whose
   `sessionId` equals the job's `sessionId`. Its `state` must be `done` or
   `stopped`; any other state, no entry, or output that doesn't parse leaves
   the session: "it may still be running" or "the session list could not be
   read".
3. **The branch check.** The job's branch (the worktree's branch, or an
   orphan's `worktreeBranch`) must be gone: git's local branches hold no
   branch of that exact name (`git for-each-ref refs/heads/<branch>`). A
   branch still there, or a read that fails, leaves the session: "its branch
   is still there". It may hold work `claude rm` could take with it: a branch
   the cleaner kept, or an orphan's branch it never read. An orphan whose job
   names no branch stays on the list: "the session records disagree".
4. **The folder check, last.** Right before the call, the cleaner checks
   again, without following a link, that nothing exists at the worktree's
   path. Anything there, a new worktree of the same name included, leaves the
   session: "something is at its folder again". This narrows, and doesn't
   close, the window in which `claude rm` would delete a folder made after the
   check (S10.2).
5. **The call.** `claude rm <short>`, claude by its absolute path, no shell,
   30 s, from an empty folder. Exit 0 is "session taken off the list"; any
   other exit, a timeout or a signal is "claude rm refused it". Its output is
   never printed.
6. **One at a time,** in the order the worktrees were removed. A failure
   leaves that session alone and goes on.
7. **No claude found** (claude is found only through an absolute `PATH`
   entry, or on Windows an npm `claude.cmd` resolved to its package's entry
   and never run itself, as the stop step does): every
   matched session stays on the list, "claude was not found", and removal
   goes on.
8. **`--recoverable` changes nothing here**: taking a session off the list
   keeps its conversation, so it is recoverable.

## S4 What show and remove print

1. **`show`,** in a block with a sure match, after the branch line: `its
   background session leaves the session list after removal; its conversation
   stays in claude --resume`. A block whose session stays prints `its session
   stays in the list: <reason>` with a reason from S2. A block with no
   matching job prints neither. Orphan blocks (S2.7) come after the worktree
   blocks, and count in `show`'s `RESULT: shown <n>`.
2. **`remove`,** after each removed worktree's line: `session taken off the
   list` or `session stays in the list: <reason>`, a reason from S2 or S3.
3. **Before `RESULT:`,** when any session matched: `SESSIONS: taken off <t>
   stayed <s>`. The `RESULT:` line, the exit codes and `show`'s last lines
   are unchanged. A session that stays never makes the exit non-zero.
4. **What the output never holds** stays as it is: no session or job id, no
   pid, no absolute path, no output of `claude`. The reasons are fixed words.

## S5 Docs, threat model and install

1. **`docs/cleaner.md`:** a section "The session" after "A finished session",
   saying S1 to S4 in the doc's own words; "What it never does" gains that it
   runs `claude rm` only on a sure match, only once the folder is gone
   (removed by git in that run, or already gone for an orphan) and its branch
   is gone; a sentence under the exit-code table names the `SESSIONS:` line. The "Deny rules" section is
   PACT-177's and is left as it is.
2. **`pact/tools/cleaner.mjs`'s head comment** gains a paragraph for S2 and S3.
3. **The rules file's cleaner line** is unchanged; `show`'s own last lines
   already say what the session shows and runs.
4. **`docs/threat-model.md`:** no change here; PACT-177 owns the cleaner
   rules' line. The checks in S2 and S3 are mistake-catchers under
   [ADR 0175](../adr/0175-the-machine-is-trusted-and-guards-catch-mistakes.md),
   naming no attacker.
5. **Install:** no change. The deny and ask rules and the cross-harness guard
   are not touched here; the cleaner's child process is not a session's shell
   call.

## S6 Tests

In `gate/tests/cleaner.test.mjs`, with the fake `claude` the finished-session
tests already put on `PATH`, extended to answer `agents --json --all` and `rm
<id>` and to log each call. A temporary home holds the `jobs` folder. One test
per claim below; none duplicates an existing one.

## S7 Acceptance claims

- **C1** A removed worktree with one matching job in state `done` or `stopped`
  gets one `claude rm <short>` call, after `git worktree remove` and `branch
  -d`, and the line `session taken off the list`.
- **C2** A worktree that is left, for any reason, gets no `claude rm`.
- **C3** Two matching jobs, a job whose `worktreePath` or `worktreeBranch`
  differs, or a finished session whose `jobId` names another job: no `claude
  rm`, and the stated reason.
- **C3a** `show` prints the sure-match line for a block with one matching
  job, and `its session stays in the list: <reason>` for a block whose match
  fails.
- **C3b** An orphan job (S2.7) gets its own `show` block and tag; `remove
  --yes <that tag>` runs one `claude rm <short>` and removes no worktree. A job
  whose path is outside this repository's `.claude/worktrees/`, whose folder
  exists, or that git still lists gets no orphan block.
- **C4** A job in any state but `done` or `stopped`, or missing from
  `claude agents`: no `claude rm`, "it may still be running".
- **C5** A file or folder at the worktree's path after the removal (made by the
  fake git's removal step): no `claude rm`, "something is at its folder
  again".
- **C6** A jobs folder, job folder or `state.json` that is a link: no
  `claude rm` for any worktree, removal goes on, run exit unchanged.
- **C7** A job that appears between `show` and `remove` leaves that worktree:
  `left, it changed since the read`.
- **C8** No claude on `PATH`: removal goes on, no session is taken off, the
  reason says so.
- **C9** `claude rm` exiting non-zero: "claude rm refused it", the next
  session still runs, exit code unchanged, and the line above `RESULT:` is
  `SESSIONS: taken off <t> stayed <s>` with the right counts.
- **C9a** A `remove` with three sessions to take off runs `claude agents`
  once.
- **C10** No output line holds a session id, job id, pid, absolute path or
  claude's output; the last line is the `RESULT:` line as before.
- **C13** A removed worktree whose branch `branch -d` kept, or an orphan
  whose branch is still there: no `claude rm`, "its branch is still there".
- **C11** The full suite passes on CI's three jobs, and `node
  typecheck/check.mjs` passes, on the reviewed head.
- **C12** At Test, the lead's run of the built cleaner on a real finished
  session, with the real `claude`, prints `SESSIONS: taken off 1 stayed 0`,
  and E1's five facts (S11) hold; the Test record cites the line and the
  facts.

## S8 Route and boundaries

- **Tier:** Standard, set by the lead. Sensitive list: no match (no auth,
  crypto or data migration; the session list is Claude Code's, and its
  conversations are kept).
- **Qualities:** Safety (S3's order and checks), Reliability (S2's fail-to-
  "stays"), Compatibility (the `RESULT:` line and exit codes), Interaction
  (one show, one answer).
- **Out of scope:** Desktop's own sessions (S1.3); taking a session off the
  list while its worktree is still there; any change to the deny or ask rules;
  stopping a live session beyond what the cleaner already stops.
- **Order:** the build starts from `main` at or after `cb9c94aa` (PACT-170),
  once this spec is approved. E1 runs at Test (S11).
  It merges only after PACT-177, which removes the pact's deny on `claude rm`,
  is on `main` (lead decision 139); it is, as `f29022fa`.

## S9 Rollback

Revert the change. Sessions already taken off the list stay off; each is
still in `claude --resume`. No install step changes, so nothing else moves.

## S10 Left open

1. **Desktop's own sessions.** Archiving them would mean writing Desktop's
   private store while the app runs. Left for a later issue, or for the app's
   own archive.
2. **The window after the folder check.** A worktree made at the same path
   between S3.4's check and `claude rm`'s own check could be deleted by
   `claude rm`, if its own "if it's safe" check lets it. Narrowed by S3.4, not
   closed; measured by E1.
3. **`claude rm` on a session whose worktree is gone** is not yet measured:
   whether it exits 0, and whether it touches the branch or anything else.
   E1, at Test (S11), settles it. Until then, S3.3 keeps any session whose
   branch is still there (lead decision 164).

## S11 E1, at Test, and who runs it

- **E1 is C12's run, at Test** (lead decision 131, on the owner's words; it
  no longer gates the build). The lead runs the built cleaner from this
  change's worktree, `show` then `remove`, on one finished session. The
  cleaner itself runs `claude rm`. The building session records five facts
  from that run on PACT-36: (a) `claude rm` exited 0 (the `session taken off
  the list` line); (b) the session is gone from `claude agents` and from
  Desktop's sidebar; (c) `claude --resume` still lists it; (d) `claude --bg
  --resume <session id>` starts it again and it shows in `claude agents`
  (then stop it); (e) `git branch --list <its branch>` shows what `branch -d`
  left. If (a), (b) or (e) fails, the change goes back to Build, or to Design
  if S3 must change; if (c) or (d) fails, S1.2's undo changes and the owner
  decides whether the feature still stands.
- **E1's branch case** (lead decision 164), a finding for the record, not a
  gate: a finished session whose branch holds commits found nowhere else, its
  worktree gone and its branch kept. The lead runs `claude rm <short>` on it
  by hand, since S3.3 keeps the cleaner from doing so, and the record says
  whether `git branch --list <its branch>` still shows the branch at the same
  commit.
- **The deny rule and the lead's cleanup.** The owner's view, relayed by the
  lead: "you're the lead, it's your job to clean up. think that rule came from
  drift". The deny's removal is PACT-177. The cleaner's checked route (S2,
  S3) is how the lead cleans up. A
  follow-up: head-chef's cleanup reference still says the owner runs `claude
  rm` by hand, and should name the cleaner instead.
