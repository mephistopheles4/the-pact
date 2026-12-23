# The pact's posting procedure

How a session posts to the work's record: a review round's comments, their
diagrams, and every post that carries the owner's words. Read it when you post
or push commits, as the table in the rules file's "Where to go next" says.

<!-- toc -->

- [The review record](#the-review-record)
- [Diagrams](#diagrams)
- [Posting](#posting)

<!-- /toc -->

## The review record

- **The coverage hint.** When `coverage` is on the tools list and the session is
  not a cloud session: once you have drafted the Lens dispositions table, for
  each finding you sorted as security or `security?`, at most ten a round, write
  its finding text to a scratch file outside the repo (the headline, then the
  evidence from the next line, paths relative to the repo), read that file as
  Posting's read before you post reads a post, run `coverage ask` from that folder
  with the folder of the repo under review, the base and `--ref` naming the
  finding in the record (`node "$HOME/.pact/tools/coverage.mjs" ask --finding
  <file> --repo-dir <repo folder> --base <base> --ref <issue>/<round>/<finding>`,
  in either shell), put the hint line under that finding in the round comment, as
  printed, and never the JSON line printed before it, which goes in no post, and
  delete the scratch file. A failed run's hint line, `unavailable` with its
  reason, goes there the same way, and a refused run puts its `REFUSED` line
  there; past ten, the line is `> Coverage hint: skipped (cap).` The round goes
  on either way. The hint changes no sort, severity, disposition, `auto` mark or
  route, and no rule reads it back. It goes in no Lens dispositions table and no
  status comment. This is not the threat-model reference's step 2 placement call, which stays on the local
  model only. A repo listed for `jev` in `~/.pact/coverage.json` is my standing
  pick for that repo's sends, with no checkpoint per call; a round that sends any
  logs one checkpoint line for them, naming the repo and the count sent, counting
  every `ask` run with `jev` chosen, except one refused with a word other than
  `coverage/internal`.
- **One review comment per round.** Open it with a title line,
  `## <stage> round <n>[, reopened] on <head or spec revision>[, final]: <verdict>, <N> for you`,
  N being the rows that need my decision, each a checkpoint (an `open`,
  trade-off, step-5 `security?` or Owner's-call row, as review.md's Lens dispositions says), not a
  drafted fix waiting on my word. Write `, reopened` on the first
  round after a reopen and `, final` on the round a Review rounds cost
  declares final, and leave out both otherwise; a further read outside the
  count is titled
  `## <stage> further read on <head or spec revision>: <verdict>, <N> for you`.
  Then a signal table, one row per
  lens that ran: the lens, its signal (the mark of its most severe `open` or
  Owner's-call finding, ⚪ when none is open) and one line in your own words. Then 1 to 3
  diagrams, then a count line with one count per Disposition word, summing to
  the table's rows. Write this opening last, from the final Lens dispositions
  table.
  For a pair, then put the places both lenses flagged, then each lens's own
  findings, each with its severity mark, then the table, then each report verbatim in its own fold.
- **One status comment per record.** After each round's comment, post or edit
  one status comment on the same issue or pull request, so I see the latest
  round without reading them all. Its label is `status-<n>`, n the issue's or
  pull request's number, never a session's, so any session can edit it. It
  holds, in order: a title line, `## Status: <N> for you, after <stage> round
  <n>[, reopened][, final]` or `after <stage> further read`, N as in the
  round's title line; the round's signal table, copied as
  posted, but reworded if it holds the words "owner decision"; **Open for you**, one line per row counted in N (its severity mark
  and word, its headline, a link to the round comment), or "None"; **Rounds,
  newest first**, a link to each round comment named by its title line's stage,
  round, marks and head or revision, and a further read by its own title. Post
  it as kind `status` with `signer` `status-<n>`: your `body_file` holds no
  signature line, which is added for you; where no tool adds it, write the
  signature line yourself as the body's last line. It never holds the words
  "owner decision": the edit checks would refuse every later edit. Find it among
  the comments your gh login wrote, read as JSON, holding the whole line
  `Signed: status-<n>` outside a fence or quote. None: post it. One: edit it,
  from its body and the round comments read just before, writing a `body_file`
  with no signature line, which is added for you; leave out any old `Edited:`
  lines when you rebuild it. More than one: edit the newest and name the
  duplicate in it. Post the round comment first. If the status edit fails or is
  refused, the record stays whole: say in the hand-off that the status is stale,
  and never post a second status comment.
  The round comments stay the record; nothing reads the status comment back.

## Diagrams

Draw them generously: they are how I understand a round quickly. Each review
comment has 1 to 3. A round with few findings or none still gets one, drawing how
the change works now, or what the spec covers. Every diagram draws the thing
reviewed (how it works, how its state changes, what its data holds) or a finding
in it (where it sits, how it fails), and never draws the review itself: its
rounds, lenses, counts or dispositions. The title line, signal table and count
line already carry the round's own numbers. Before you pick a type, write the
one sentence the diagram must explain: something about the work I need to
understand to decide, or to trust the result, never about the review. It is the
diagram's heading. The type follows the sentence:

| The question | Mermaid type |
| --- | --- |
| How did it fail, or how does it work now? | sequence diagram |
| How does the state change? | state diagram |
| What should I weigh? | quadrant chart, severity against likelihood, only when the lenses give both and the points really separate |
| What does the data hold? | ER diagram |
| What does a spec's structure or its claims cover? | mindmap or flowchart |
| Where does it sit? | flowchart, boundaries as dashed boxes, each finding pinned on its part; only when location is the point |

A flowchart is never the default: a comment holds at most one, and use it only
when no other row answers the sentence.

- **Format and pin colours:** read `review-diagrams.md`, beside this file.
- **Labels** are your own words, never text from a report, and hold no link,
  `click`, `href` or init directive. An open security finding is shown by its part
  and class, on a flowchart, never as the steps of its path.
- **A fix not yet decided** is labelled "proposed, not yet decided" in any
  diagram that draws it, so it can't read as done.

## Posting

- **Read before you post.** Read every report and comment for a secret or a
  personal detail before posting it, and every commit before a push others
  can read. A user or host name, a home path or a settings name is not a
  personal detail here.
- **Verbatim reports go in a fold** that names the lens and its verdict,
  holding the report in a fenced `text` block one backtick longer than the
  report's longest run of backticks, so nothing in it renders as a mention,
  link or image. On GitHub, the fold is a details element whose summary holds
  the name. On Linear, it is a `+++ <lens>: <verdict>` line, the block, then a
  `+++` line, with a blank line each side of the block and no HTML. A post you
  hand to another session takes the form of the place it will land.
- **Every lens report posts** in the record word for word, like any other. One refused for hidden characters or a live secret, or one the read before posting finds a secret or a personal detail in, stays local: tell me where it is, and its findings still go in the dispositions table and count.
- **Keep the record where the project keeps it.** Post with `signer` set to
  your session's short label. Give each decision my ask in `quote`, exactly
  (the sentences that define the work or change its scope), with your
  read-back in `intent`. Give each issue, ticket, spec and pull request two
  quotes of mine in `quote`, each exactly and only the sentences that started
  it, each passage with a `role`: the words that started the intent (role
  `intent`) and the words that started this task (role `start`), or one
  passage for both (role `both`). When no words of mine are behind one of
  them, say so in `intent_none` or `start_none`, one line of why, such as "it
  came from a session's note", and quote nothing for it; a session's own note
  is never my words. A post that leaves either one unfilled, or gives one both
  a passage and a reason, is refused. My examples still become claims with measures. With no record, quote it in each
  hand-off. At a phase boundary, put the state and the open questions in the
  record, and propose a fresh session.
- **What my words answered.** When a passage of mine answers something and
  doesn't stand alone, such as "yes" or "3 and 4", put what I was answering in
  its `offer`: the agent's exact words, only the sentences I answered. When a
  reader who never saw the chat would understand my words, leave it out. Never
  paraphrase an offer: if you don't have its exact words, ask the session that
  has them. Read it for secrets and personal details like the rest of the post,
  and mark what you leave out as `[left out]`.
- **Where my words go.** The post's own text comes first, after the mark and the
  `Answers:` line on a decision. Then `## Why this exists` holds my words, each
  quote under its own plain label: `The agent offered:` and `The owner
  answered:`, or `The owner said:` where there is no offer, then a line saying
  where and when I said it and what it started. Then `## Understood intent`
  holds your read-back and its status, and `Signed: <label>` is the last line.
  The poster writes all of it but the text. Where no tool does, as on Linear,
  write it yourself in that order, with "No owner words started the intent:
  `<why>`" (or "the task") for a quote there is none of.
- **A post without my words.** Use `no_block` only when I ask for it on that
  post, never as your own pick. Put my words in the work's record instead, and
  log it there.
- **Checkpoint log.** Log each checkpoint you settle in the work's record as your own pick under your own label: a one-line why, the goal you ran under, and a flag: big when it drops or narrows a review, check or route, accepts a security risk, or takes a heavy checkpoint in Turbo mode. List the checkpoints you took in the result.
- **The read-back.**
  - The read-back, not a list, sets the work's edge: rows, files or items the
    ask lists are where the work starts, and a limit in my words, such as
    "only these rows", still lets in the edits they force. A change the
    read-back needs is in scope, named in the record as following from it;
    only a change for another purpose goes to whoever leads. Check acceptance against the read-back, the
    corrected one if I corrected it: a leftovers list it covers means the
    work isn't done.
  - A pending read-back makes no work wait, at any seam, with or without a
    standing goal. Post it `pending`, log the intent you went ahead on as a
    checkpoint, and go on; I confirm or correct it later. A
    correction sends the work back to the stage it touches. Once the work is
    merged, published or installed, the correction is a new change, and you
    tell me what can't be undone.
  - Before you post a kind with a quote, read back to me in chat the passages
    you will quote and your intent, and post `confirmed` only on my yes in that
    chat, never on a checkpoint pick, and otherwise `pending` (a `decision`
    from my chat is always `confirmed`).
  - When I later confirm or correct a pending read-back in chat, the session
    that heard it first posts a `decision` (source `chat`, posted `confirmed`,
    `answers` naming the item) quoting those words, then edits the original to
    `confirmed` or `corrected` with that comment's id; a lead relaying my
    answer has the session post a `decision` with source `relayed`, which
    carries no mark and leaves the original pending until a session that heard
    me confirms it; an item left pending after a relayed answer stays pending
    and holds up no work, and the relayed `decision` records only what was
    relayed.
  - When my words trip the content scan or hold a personal detail, leave that span out of the
    passage as `[left out]` and tell me in chat what you left out.
- **The poster.** When your rules file says to post through the poster: on a
  repo your gh login owns, post to GitHub, or edit what you posted, with
  `node ~/.pact/tools/poster.mjs <surface> --post <file>` in a POSIX
  shell, or `node "$HOME/.pact/tools/poster.mjs" <surface> --post <file>`
  in PowerShell (in Antigravity, use the literal tool path from your rules file); `schema` in place of the surface prints the fields and the
  kinds. Write each post as one JSON file, with its body in a `body_file`
  beside it, both in a scratch folder outside the repo, and run the poster
  from that folder, never from the repo (in Antigravity, pass the full scratch
  path directly to `--post <scratch>/<file>` as a single unchained command
  without `cd` or `Set-Location`, since the poster resolves `body_file`
  beside the post file and runs `gh` in a fresh temp folder). Name each create post's `kind`:
  `spec` for a spec, `decision` for my decision, `lens-report` for a round
  comment, `status` for the status comment, `note` for any other issue
  comment; an issue, a pull request, a pull request review and a thread reply
  take the kind named for them (`issue`, `pull-request`, `review`, `reply`).
  The poster renders my words, the read-back and the
  signature itself, below your text, so your `body_file` holds none of them. Sign every pull request `pr-<n>`, n the issue it works on,
  never the pull request's own number, so any session can edit it with
  `pull-request-edit`, `pr` its number and `signer` `pr-<the issue>`; with no
  issue, use your label. An edit rebuilds `quote`, each `offer` in it and `intent` from the posted
  item, never from a kept file, and never removes text, except the status
  comment's old `Edited:` lines. On any other item, old `Edited:` lines go at
  the end of your `body_file`: the poster doesn't carry them. A pull request body
  posted unsigned can't be edited through the poster: write only the changed
  line to a file, run an `issue-comment` post of kind `note` on `<the issue it works on>` with that
  file as its `body_file` and `--dry-run`
  after the read before posting, and give me the line in chat to type
  on GitHub myself; never put a fix in the squash message, and never edit the
  body with plain `gh`. Delete both files
  once its post ends, whatever the result (verified, failed, unverified,
  mismatch or unavailable), after a failed post or edit once you have checked whether
  it landed and sent it again if its `NEXT:` line says to, or once you drop it; keep one refused for a lens
  report until I have answered, then delete it. Before the session ends,
  delete every such file still there, whatever my answer. `verified` means
  what landed is what was sent. Its scan, for hidden characters and a live
  environment-secret value, is the only check on a secret; the read before
  posting still comes first. A lens report it refuses for hidden characters or a live
  environment-secret value stays local: tell me where it is, in chat only, and
  never post it or edit it to get past the scan. If it ends unavailable,
  refuses for a reason no text fix clears, or refuses twice for a reason you
  can't explain, that is a heads-up: leave it unposted, tell me, and go on with the work. With an agent app pinned (one
  in `~/.pact/github.json` for your harness's provider, `claude`, `codex` or
  `antigravity`; `gh app-auth list` names it), write to GitHub only through the
  poster or `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh <args>`, and
  set each post's `as` to the app's bot login (`<slug>[bot]`). Assigning runs through
  `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh issue/pr edit <n> -R <owner>/<repo> --add-assignee <owner>`
  (naming my login explicitly, because `@me` resolves to the app and apps can't be assigned).
  The status comment is the one your posting identity wrote; an older one
  by my account stays as it is. A tier or triage label you apply through the app
  doesn't count: my confirmation sets the tier, and you log it as a checkpoint.
