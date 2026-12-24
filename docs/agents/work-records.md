# Where work lives

Read this when you plan, close out or record work: plans, ADRs, logs, the PR checkbox and the README's figures.

- **Work items:** GitHub issues on `mephistopheles4/the-pact`. See
  [`docs/agents/issue-tracker.md`](issue-tracker.md). Cite a commit by its short
  hash; GitHub links it only once the commit is on the remote.
- **In a repo under [Linear](issue-tracker.md#linear),** the work lives
  there, and its rules replace the assignee step.
- **A session assigns the issue it takes.** When it starts work on an issue,
  it assigns the owner (`--add-assignee`); if it stops before the work is done,
  it removes the assignee (`--remove-assignee`). While an agent app is pinned,
  run
  `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh issue edit <n> -R <owner>/<repo> --add-assignee <owner>`
  (or `--remove-assignee <owner>`), naming the owner's login explicitly
  (`@me` resolves to the app); with no app pinned, run
  `gh issue edit <n> --add-assignee '@me'` (or `--remove-assignee '@me'`).
- **Each PR a session opens gets the owner as assignee,** under Linear too:
  while an agent app is pinned, run
  `gh app-auth exec --repo github.com/<owner>/<repo> "--" gh pr edit <n> -R <owner>/<repo> --add-assignee <owner>`
  naming the owner's login explicitly; with no app pinned, run
  `gh pr edit <n> --add-assignee '@me'`.
- **Plans:** a plan, its review rounds and its probe records live on the
  issue, as the body and comments. When a spec is cut into tickets, its
  document stays on the parent issue and each ticket is its own sub-issue holding its
  own plan and records; the ticket's PR closes the ticket, and the owner
  closes the parent once its last sub-issue closes
  ([tickets as sub-issues](issue-tracker.md#tickets-as-sub-issues)).
  The tree holds no plan and no spec
  ([a change's spec](issue-tracker.md#a-changes-spec-is-a-document-on-its-item)).
  A record a check can run becomes a test or fixture beside the code it checks.
- **When the work finishes:** a change to the pact text or the gate becomes
  one dated narrative in
  [`docs/log/`](../../docs/log/), ending in a **Record** list of the issue comments
  that hold the verbatim plan, reviews and probe records. Other work writes
  none. The PR
  that finishes a piece of work carries what it owes, and a session doesn't
  report the work as finished until that is merged. If that PR can't carry
  them, for example a security-set record merged before the narrative is
  written, the session opens a docs PR before it is cleaned up.
- **Folding logs:** a session that writes a log folds any log older than a month
  into [`docs/log/older.md`](../../docs/log/older.md), one level down under its
  own title, and repoints the links to it. No test checks those links.
- **Every PR carries the close-out checkbox.** GitHub fills a PR from
  [`.github/pull_request_template.md`](../../.github/pull_request_template.md) only
  in the web UI; `gh pr create --body` skips it. So a session that opens a PR
  from the CLI makes the template's checkbox line the first line of the
  `body_file` its poster post names, copied word for word, and sets the post's
  `signer` to `pr-<n>`, `<n>` being the issue it works on, so any session can
  fix the body through the poster. The poster renders the block with the
  owner's words below the `body_file` and adds the `Signed: pr-<n>` line itself, so the
  `body_file` holds neither, and the pull request opens with the checkbox line; no check reads the checkbox line's position, and
  GitHub renders a task item anywhere. It ticks the box when the PR finishes
  the work, and leaves it unticked otherwise.
- **Finding a decision or a log:** decisions start from the index
  [`docs/adr/README.md`](../../docs/adr/README.md), one line per file; add a line
  there with every new ADR. Logs have no index: their file names carry the date
  and the topic, and folded logs are titled in `docs/log/older.md`.
- **The README's figures:** after a change to a source in `docs/img/src/`, rerun
  `node docs/img/build.mjs`. `gates/tests/readme-figures.test.mjs` fails while an
  SVG is stale and when a line overflows its box; no test checks the figures'
  words.
- **Vocabulary:** [`CONTEXT.md`](../../CONTEXT.md), created when a term first needs
  pinning down. See [`docs/agents/domain.md`](domain.md).

## When a decision changes

An ADR says only what holds now ([ADR 0232](../adr/0232-an-adr-says-only-what-holds-now.md)).
Some older pages are not rewritten yet and carry a line such as "Superseded in
part", "Amended by" or "Reversed by". Where two pages disagree, the higher number holds,
unless the lower one has a later dated line on that point.
This section wins over any skill that says to keep old ADRs or mark them superseded.

- **Part of it changes:** edit the ADR so it says only what holds now, in the PR
  that makes the change. Fold in any older "Superseded in part" or "Amended" line.
  Add a dated line on what changed and why to its "How this was decided" (add the
  section if it has none), and fix its line in the index.
- **It is replaced or reversed,** in this order, in one PR:
  1. Write the new ADR, with a line on what was dropped and why.
  2. Read the old ADR whole and search the repo for its number. Move anything in it that
     still holds (a reason, a control, an accepted risk) into a current page.
  3. Have someone who didn't write the change compare the old page with its new home.
  4. Point each link to it at the new ADR, or make it plain text. In a dated
     log, point it at the file on GitHub at a commit that has it.
  5. Delete the old file and its index line, and add its row to the index's
     [Deleted list](../adr/README.md#deleted): number, old title, what replaced it and the
     date. The row never says what the page decided.
- **Numbers are never reused.** A new ADR takes the next number after the
  highest in the index, the Deleted list included.
- **The check** is `gates/tests/adr.test.mjs`. It fails on an ADR that carries such a line, a
  relative link to an ADR that isn't there, a number used twice, and a number with neither
  a file nor a row. Pages that still carry such a line are in its `TO_REWRITE` list, by the
  item that rewrites them. Take a page off when you rewrite it, and never add one.
