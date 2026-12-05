# Spec: the cleaner removes package links, keeps submodules, and says why git refused

Status: proposed (Standard tier, `PACT-170`), one pull request.

- **Intent:** a finished worktree that ran a package install is removed by
  `remove`, like any other, without anything outside the worktree being
  touched through a link. A worktree git will always refuse is kept by `show`
  with the reason and the one command that removes it by hand. When git
  refuses anyway, the owner can read what git said.
- **Business driver:** the owner's time. Every session in a pnpm repository
  leaves a worktree the owner cleans by hand today. The project names no
  business driver of its own; this one is the issue's.
- **Trade-offs:** reliability (finished worktrees go) over defence in depth
  for one class of link (S2): a symlink inside `node_modules` whose target the
  cleaner has read and walked to a place inside the worktree no longer keeps
  the worktree. Interaction capability (git's reason shown) over the rule that
  the cleaner prints no git text (S6): one escaped line, in quotes.

<!-- toc -->

- [S1 What was seen](#s1-what-was-seen)
- [S2 A package link](#s2-a-package-link)
- [S3 show](#s3-show)
- [S4 remove](#s4-remove)
- [S5 A submodule keeps its worktree](#s5-a-submodule-keeps-its-worktree)
- [S6 git's reason](#s6-gits-reason)
- [S7 What each kept check stops](#s7-what-each-kept-check-stops)
- [S8 Bad cases each new path is seen to catch](#s8-bad-cases-each-new-path-is-seen-to-catch)
- [S9 Acceptance claims](#s9-acceptance-claims)
- [S10 Docs, rollout, rollback](#s10-docs-rollout-rollback)
- [Left out](#left-out)

<!-- /toc -->

## S1 What was seen

1. **Package links, reproduced.** `show` on a stuck worktree in a pnpm
   repository on Windows keeps it with "holds a link". It holds 1880 links,
   every one a directory symlink inside `node_modules`, with a relative target
   that resolves inside the worktree (`..\..\picomatch@4.0.7\node_modules\picomatch`,
   and `.pnpm\...` at the top of `node_modules`). Node's `unlinkSync` on a
   directory symlink or a junction removes the link and leaves its target, and
   on a real folder it refuses with `EPERM` (probed on Windows, Node 24.22).
2. **git refused, traced.** `show` names the other worktree as a plain
   candidate with a tag, and `remove` answers "left, git refused it" each
   time. Its admin folder (`<repo>/.git/worktrees/<name>/`) holds
   `modules/...`, a submodule's git folder. `git worktree remove` without
   `--force` dies on a worktree "containing submodules" (git's
   `validate_no_submodules`: a `modules` folder in the admin folder, or a
   gitlink in the index at a populated path). The cleaner knows of submodules,
   since they bar the override (#523), but its yes path still gives a tag. The
   existing test of `remove` on a submodule asserts that refusal. The cleaner
   also drops git's stderr (`makeGit` keeps stdout only), so git's reason was
   never seen. Traced by reading the admin folder's files; no git ran in that
   worktree and nothing was removed.

## S2 A package link

`walkTree` returns, with its links, which of them it listed only by the
real-path test (a folder whose real path differs from where the walk found
it, a reparse point Node lists as a plain folder): `reparse`.

A link the walk lists is a **package link** when all of these hold:

1. **Where it sits:** a part of its relative path before its own name is
   exactly `node_modules`. The walk never enters a link, so no part of the way
   to it is one, and a `node_modules` that is itself a link is no package
   link.
2. **What it is:** the listing showed it as a link, so it is not in
   `reparse`; and no part of its path is named `.git` in any letter case.
   git reads the files behind a `.git` entry as pointers, so where the link
   leads is not enough for one.
3. **Its target's text:** the target, read once as text, is a plain local
   path that is not remote, and resolved by its text against the link's
   folder (as Windows resolves `..` in a symlink target) it is inside the
   worktree's root and not the root itself. This runs before any folder on the
   way is listed, so a target on another drive is never listed.
4. **Where it leads:** the cleaner's own link walk, `walk` (the function
   `realOf` calls), run on the link's path, reads the link and follows its
   target. `walk` lists folders and reads links, and never opens, stats or
   resolves a part a listing has not shown (#442). Its result must:
   - not be `REMOTE` (a remote path, a target that is not a plain local
     path, more than 40 hops, or any doubt), and `walk` must not throw;
   - have followed at least one link, so the link's own target was read and
     not a stop above it. `walk` gains a `hops` field on its `{ real, rest }`
     result for this; `REMOTE` and `realOf` are unchanged. No link above the
     worktree can supply the hop, since `walkTree` refuses a root whose real
     path differs;
   - end in a place, `real` joined with the parts left unwalked, none of them
     `.` or `..`, that is inside the worktree's root: compared with `within`
     (folded on Windows only, as the cleaner's `fold` does) against the root
     `walkTree` accepted, and not the root itself.
   No real-path call runs on the result. A target that does not exist ends
   where the walk stopped after reading the link, and counts by the same test.
5. The walk's listings are cached for one worktree's check, so 2000 links
   don't list the same folders 2000 times. There is no total step budget
   across links; each walk keeps its own caps (40 hops, 4096 steps).

The check is an exported function, `packageLinks(root, links, reparse,
platform, io)`, returning the sorted links when every link is a package link,
else null. `io` holds `readdir` and `readlink`.

A worktree is read on as a candidate, without `--recoverable`, when every
link the walk lists is a package link. One link that is not keeps the
worktree as today: "holds a link: ...", every link listed. With
`--recoverable` nothing changes: a link keeps its worktree, as "what git does
not hold".

## S3 show

- The package links join the facts, sorted, as `packageLinks`, so the tag
  covers them: a link added, dropped or changed since `show` reads as changed.
  The facts carry no key when there are none, so other tags are as before.
- The block gains one line, the count and not the list:
  `  package links: <n> inside node_modules; remove deletes each link itself, never what it points to`.
- Every check after the link keep runs as today: the `.git` pointer, nested
  `.git` entries, S5's submodule keep, `git status` and the override read.
  git now runs in a worktree that holds links, each of which the cleaner has
  walked to a place inside the worktree, so nothing git follows leaves it.

## S4 remove

For a candidate with package links, matched by its yes tag or its override
pair, after a finished session is stopped and after the override's last read
(both as today), and before any lock is lifted:

1. Each package link is deleted by one `unlink` on the link's own path, never
   a recursive delete, never on its target. `clean`'s `io.unlink` stands in for
   it in tests; it defaults to `unlinkSync`.
2. The first one that fails stops the deletes, and the worktree is left:
   `left, a package link did not come off (<code>): "<link>"`, `<code>` the
   error's code (`EPERM`) or `unknown`, then
   `  remove that link itself, never with a recursive delete: from the worktree, rmdir "<link>" in Command Prompt, rm "<link>" elsewhere; then run show again`,
   the link written with the platform's separator.
   No lock was lifted and git was not called. Links already deleted stay
   deleted. The failure is caught in `removeCore`, so later worktrees in the
   same run still go.
3. Then the removal runs as today: unlock a stopped session's lock, `git
   worktree remove`, `git branch -d`.
4. If git then refuses, the left lines gain
   `  its package links were deleted; a package install puts them back`.

## S5 A submodule keeps its worktree

- In every run, after the nested `.git` check and before `git status`, a
  worktree whose folder is present is kept when git's removal would refuse it
  for a submodule, by git's own test: a `modules` folder in its admin folder,
  or a gitlink in its index whose path holds a `.git` entry (populated). B9
  checks this against the git that CI runs: git refuses a populated one for
  its submodule, and a gitlink folder holding a file and no `.git` not for a
  submodule (seen in the gate's container run; a reviewer's reading of git's
  source as "any non-empty folder" did not hold there). An index path
  that could climb out of the worktree is a failed read and keeps it as
  today.
- The block: `  kept: holds a submodule, which git will not remove without --force`,
  then
  `  to remove it by hand, first run git status in it and in each submodule: --force deletes their changed and untracked files. Then, from the repository root:`,
  then, when git lists the worktree as locked,
  `    git worktree unlock .claude/worktrees/<name>`, then
  `    git worktree remove --force .claude/worktrees/<name>`,
  then the populated gitlink paths under `submodules:`.
- It gets no tag and no override tag. The override already refused a
  submodule (#523); this moves the refusal from git, at `remove`, to `show`.
- `--recoverable` keeps a populated submodule earlier, as today ("a filter
  program could run"); S5 adds the `modules`-folder case there too.

## S6 git's reason

- `makeGit` keeps git's stderr as well as its stdout. Nothing else prints it.
- After a refused `git worktree remove` or `git worktree unlock`, the left
  lines gain one line: `  git said: "<line>"`. `<line>` is the last line of
  stderr that starts with `fatal:` (git's own `die` comes last, after any line
  a child `git status`, a filter or a fetch wrote), else the last that starts
  with `error:`, else its first line with text, else the line reads
  `  git said nothing`.
- Before anything else, the worktree's absolute path (as `git worktree list`
  gives it) becomes `.claude/worktrees/<folder>`, the main worktree's becomes
  `<repo>`, and then the home folder becomes `~`, each in its written form and
  with every `\` as `/` and every `/` as `\`, and on Windows and macOS in any
  letter case. Any `user:password@` after `<scheme>://` is dropped. Then the line is cut to 300
  characters, with `...` after a cut, then escaped and quoted as a file name
  is: every control, format, separator or direction character escaped, a
  quote escaped, in quotes. On this line only, every character outside ASCII
  is escaped too (lookalike quotes, marks, variation selectors), so outside
  text can't seem to close the quotes.
- The line can carry a file name git quotes and, for a lock taken after
  `show`, the lock's reason, which the cleaner prints nowhere else. Like
  every line of `remove`, it goes to chat only, never to a record.
- The header comment and `docs/cleaner.md` change "never prints git's own
  output" to say this one line is the exception, and what it can carry.

## S7 What each kept check stops

Attackers come from the threat model's scope: outside input is in scope, and
what the machine makes from it (a package install's files) stays outside
input. Sessions and programs the owner starts are trusted; a check against
their mistakes needn't hold against an attacker (ADR 0175).

| Check kept | Stops |
| --- | --- |
| A link outside `node_modules` keeps its worktree | A cloned repo's committed link, aimed at a share or at a folder outside the worktree: git's status or removal following it sends the owner's Windows sign-in to that host (#442) or deletes outside the worktree (#454). Outside input. |
| A link in `node_modules` whose target the walk can't read and place inside the worktree, or whose target's text places it outside, keeps it | A link pnpm builds from a registry package's or a clone's metadata (`link:` and `file:` specs, aliases, `bin` names), or a symlink committed to a clone, aimed at a share, another drive or outside the worktree. Outside input, the same two harms. A package that runs install scripts is already in "What you install and CI run". |
| A link named `.git` is never a package link | The same attacker: git reads the files behind a `.git` entry as pointers (`gitdir:`, `commondir`) and can open a share named there during `show`'s status (#442). |
| A reparse point found only by the real-path test is never a package link | The same attacker: its target was never read, so where it leads is unknown. |
| The target is followed by listings and link reads only, with no real-path call on the result | The same attacker: a stat or a real-path call on a junction aimed at a share can contact that host before any check sees the target (#442 C15). |
| `--recoverable` keeps every link | No attacker: the owner's choice to keep what git does not hold. |
| Each link deleted by one unlink, never recursive; `EPERM` on a real folder stops that worktree | No attacker: a mistake in the cleaner or a folder swapped by the owner's own programs. Race re-checks are gone by ADR 0175; the tag still catches a change since `show`. |
| A submodule keeps its worktree (new keep) | No attacker: a mistake, a tag that only meets git's refusal. |
| git's line escaped, in quotes, paths made relative, the last `fatal:` line taken | A clone's file name, which git quotes in its message, carrying control or direction characters or lookalike quotes that restyle the chat or pass for the cleaner's own words, or a forged `error:` line ahead of git's own. Outside input. This line is a new, narrow route for outside text into a session; it is listed for the owner under the threat model's step 5. |

Left as accepted lows (spec round 2): no total step budget across one
worktree's links, so crafted chains can slow `show` (each walk keeps its own
caps); no attacker reaches more than a slow `show`.

## S8 Bad cases each new path is seen to catch

Each is a gate test that fails if the check it names is taken out. B2, B10
and B11 are unit tests on `packageLinks` with a stubbed `readdir` and
`readlink`, as the existing `realOf` tests stub them; the rest run `clean` on
real links (a junction on Windows, a directory symlink elsewhere).

- **B1** A link in `node_modules` whose target is a folder outside the
  worktree: kept, "holds a link", no unlink, the target untouched.
- **B2** A link in `node_modules` whose target reads as a network path
  (`\\h\s` on Windows, `//h/s` elsewhere): not a package link, and no
  `readdir` or `readlink` call names the target.
- **B3** Package links beside one link outside `node_modules`: kept, every
  link listed.
- **B4** A `node_modules` folder that is itself a link: kept.
- **B5** A chain: a package link to a second package link whose target leaves
  the worktree: kept.
- **B6** A package link whose unlink fails (`io.unlink` throws `EPERM`): left
  with the code and the link named, no unlock, no git call to remove it; a
  second candidate in the same run is removed.
- **B7** A package link added after `show`: `remove` reports it changed, and
  deletes nothing.
- **B8** git refuses for real: a worktree locked with a reason holding a
  direction character, and one holding an untracked file. The `git said` line
  shows the worktree's path as `.claude/worktrees/<name>`, no absolute path,
  and the character escaped. On Windows this uses git's own forward-slash
  form. A stubbed stderr whose first `fatal:` line holds `https://u:p@h/r`
  and whose last is git's refusal prints the refusal, and no `u:p`.
- **B9** A worktree with an initialised submodule: kept by `show` with S5's
  lines and no tag; one whose admin folder alone holds `modules`: kept; a
  gitlink folder holding a file and no `.git`: not kept for a submodule, and
  git's own refusal of it names no submodule; and a locked one: the unlock line comes first, and running the printed commands
  removes it.
- **B10** A `node_modules` folder `walkTree` lists only by the real-path test:
  `walkTree`, with a stubbed real-path call, puts it in `reparse`, and
  `packageLinks` given that output says it is not a package link.
- **B11** A listing that hides the link's parent from the walk, so it stops
  before reading the link: not a package link.
- **B12** A link named `.GIT` in `node_modules`, leading inside: not a
  package link.
- **B13** A target whose text, `..` resolved by text, leaves the worktree
  though the walk through a link would place it inside: not a package link.
  A target outside the worktree: not one, and no folder on the way to it is
  listed. A link whose target passes through a second link that leads
  outside: not one, and the walk lists and reads nothing outside the
  worktree (its io refuses any folder neither inside nor above the root, and
  any link outside it).
- **B14** git's line holding `”`, `＂` and a variation selector: each
  escaped.

## S9 Acceptance claims

- **C1** A worktree whose only links are package links is a candidate: `show`
  prints the count line and a tag, and `remove` with that tag deletes each
  link, then removes the worktree and its branch, every target left in place.
  Run on all three CI jobs; on macOS from a temp folder under `/var`.
- **C2** B1 to B5, B10 and B11 each make the worktree, or the check, keep;
  with `--recoverable` package links keep their worktree too.
- **C3** B6 and B7 leave the worktree as S4 says.
- **C4** A refused `git worktree remove` or `unlock` prints S6's line; B8
  holds; a refusal with empty stderr prints `git said nothing`.
- **C5** A worktree with no links and no submodule gets the same tag and
  block as before this change (the facts gain no key).
- **C6** B9 holds, in both modes.
- **C7** Performance: `show` over a worktree with 2000 package links in one
  `.pnpm` folder finishes in under 10 seconds on each CI job.

## S10 Docs, rollout, rollback

- `docs/cleaner.md`: What it keeps (the link keep's exception, the submodule
  keep), What it never does (the unlink, git's one line), When it leaves
  something (the new left lines). The cleaner's header comment the same. One
  ADR: the cleaner deletes package links itself. One dated log.
- After the install, the lead or a session runs `show` on the worktrees
  stuck today (two pnpm worktrees, one with a submodule) and puts the
  RESULT counts in the record; their removal is a checkpoint as always, and
  the submodule one is the owner's by hand.
- Rollback: revert the pull request and reinstall; package links keep their
  worktrees again and submodule worktrees get tags git refuses. Nothing is
  migrated and no state is kept.

## Left out

- Links outside `node_modules`, such as a Python `.venv`: kept as today.
- An override for a submodule worktree: still refused (#523).
