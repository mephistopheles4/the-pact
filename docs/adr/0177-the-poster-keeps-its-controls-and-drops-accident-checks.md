# The poster keeps its controls and drops accident checks

The poster loses six accident checks, none a threat-model control and none relying on an agent app, and the page-faithful copies behind its content scan (PACT-115). Replaces ADR 0076, the check of the Lens dispositions table; ADR 0083, the refusals of wrapped prose and relative links; and ADR 0122, the copies that read a text as GitHub's page shows it. Amends [ADR 0117](0117-a-review-comment-opens-with-a-human-layer-and-folds-its-data.md) (its fence check), and [ADR 0120](0120-the-poster-edits-signed-posts.md), [ADR 0144](0144-the-status-comment-and-pull-request-bodies-are-signed-by-item.md) and [ADR 0152](0152-the-poster-takes-a-strict-json-post-with-quote-and-intent.md) (the reason lines), and [ADR 0090](0090-lens-findings-carry-their-state-against-the-base.md), [ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md) and [ADR 0138](0138-a-review-comment-opens-with-one-to-three-diagrams.md) (what they say of `table/state`, `edit/leak` and `fence/unclosed`).

The owner's ask, by voice to the lead's session, as PACT-115 quotes it: "I feel like we could easily start one planning session that audits what is already covered by the threat model and what is already covered by the GitHub app and deletes all of that from the poster. But we should also make sure that it would work without the GitHub app because people could install one or the other or both, right?" The picks below were approved by the owner, relayed by the lead.

## How a check was sorted

A check the threat model names as a control stays: the threat model relies on it, so it never counts as covered by it. An agent app covers little: its token reaches one repo of the pinned owner, and its text never counts as the owner's. Neither holds with no app pinned, so a check that protects the owner's record stays for that install.

## What stays

| Check | Why |
| --- | --- |
| The strict schema (`post/*`) | A threat-model control |
| `secret/env`, the app token included | The only secret check the threat model relies on; no scanner knows live values |
| `text/hidden` on the characters as written, and `text/hidden-line` | A threat-model control, and what keeps the signature in sight |
| `edit/author`, `edit/target` | A control, and no edit of the wrong item; with an app pinned, the author may be any of the owner's pinned apps ([ADR 0244](0244-any-of-the-owners-apps-edits-what-another-posted.md)) |
| `edit/unsigned` | With no app, the owner's own comments share the session's login, so this stops a session editing the owner's typed words |
| The read-back compare and every exit code | The poster's core job |
| The poster never rewrites a body | A rewrite would post text the session never wrote; what lands is what it wrote and checked |
| `as/not-app`, `pin/check`, `app/token` | A control with an app |
| `as/missing`, `as/differs` | With no app, nothing else says which login a post goes out as |
| `owner/github` | GitHub follows a renamed or transferred repo, so the poster asks it who owns the repo and refuses one whose owner changed. It misses a repo renamed under the same owner, and an old owner name someone else has taken since. Who owns the repo is otherwise no reason to refuse; the login's or the app's own access decides |
| The decision mark and owned lines (`edit/decision`, `post/owned-line`), read as plain text and after NFKC | With no app, a forged "Owner decision, from chat." under the owner's login counts as the owner's decision |
| The `file/` rules and `text/body-length` | Small, and no read of the wrong file |
| The ask and read-back machinery | It carries out `review.md`'s record rules, which neither the threat model nor an app does |

## What goes

Each is an accident check, none is a control, and none relied on an app's identity, so each cut holds with no app pinned.

| Cut | Why it holds with no app |
| --- | --- |
| The Lens dispositions table check (`table/`) | A format backstop for review records; it never ran on a record kept off GitHub |
| `fence/unclosed` | It kept the table check honest; an open fence shows text as code and hides nothing from a reader of the source |
| `text/hard-wrap`, `link/relative` | Cosmetic; an edit fixes either. GitHub shows each line break inside a paragraph of a post, and a relative link there gives a 404 |
| The `reason` field, the `Edited:` lines and `edit/reasons` | GitHub's edit history keeps every version and its editor; the signature line still names the session. The threat model already accepts an edit of relied-on text |
| `edit/record` | `edit/unsigned` already narrows who edits a record, and history keeps the old text |
| `edit/leak` | The new body is still scanned |

## What is slimmed

- **The content scan** goes back to the floor it had before #394, with two additions: copies that also strip control characters, and, added to its short list of names, the named references whose value is a hidden character, which the `entities` package decodes (PACT-294). It reads each text as written; as six normalised copies, three readings each with comments removed or only their markers; and as the copy with comments removed and control characters stripped, with links and marks folded. Two of the six are the floor's own: they keep control characters and decode the floor's names only. Two keep control characters and decode the added names too, and two strip control characters and decode them. No reading replaces another: a stripped control character can break a tag it held together, and an added name can turn visible text into a tag that a copy then removes. The build's first two heads each lost refusals the floor made, one each way, and its third lost one the head before it made, with both at once; its Test found all three. The HTML5 name table, its legacy names, the page decoder, the three page-faithful copies and the table's digest test go.
- **The edit and owned-line readings** read a text with its invisible characters removed, as written and after NFKC. They fold no markup, no entities and no look-alike letters.

## No gitleaks

It can't see a live value, so it can't replace `secret/env`. Matching token shapes is what [ADR 0126](0126-secrets-are-held-by-a-read-not-by-the-poster.md) took out on purpose. It is a Go binary on every machine, where the poster needs only Node and one npm package. GitHub's secret scanning already reads posted text for known shapes, with nothing to install. A pre-push hook for commits would be its own work.

## What it costs

- **Page-only forms now pass.** A live secret's value split in a form only the #394 readings read is no longer refused: a padded number past the digit cap with no semicolon; a tag shape the page shows as text (made by decoding, in a fence or code span, escaped, with a filtered tag name or a no-break space, or one the grammar rejects); a legacy name with no semicolon, `&shy` aside; raw HTML the page hides or ends elsewhere (processing instructions, declarations, CDATA sections); and a tag carried onto the next line of a block quote. The scan rows that show them are `394-C5-padded-no-semicolon`, `394-C7-page-decoded-tag`, `394-C8-bare-fenced-tag`, `394-C17-raw-html-grammar`, `394-C18-rejected-tag-run`, `394-C19-page-escaped-tag`, `394-C20-page-code-span`, `394-C21-legacy-no-semicolon`, `394-C22-filtered-tag-name`, `394-C23-non-ascii-tag-space`, `394-C24-pi-first-gt`, `394-C24-cdata-first-gt` and `394-C25-quoted-tag`. The owner accepted this trade-off, relayed by the lead: "I agree with dropping it."
- **An encoded hidden character passes,** as it did before this change: a copy that decodes `&#x200B;`, `&#8203` or `&ZeroWidthSpace;` strips the character before the check. The build spec's claim that they are refused was wrong, at its base too. Refusing them would be a new reading, and none was added.
- **A create post whose body leaves a fence open** posts, and the fence swallows its own `Signed:` line, so every later edit of it is refused `edit/unsigned`.
- **A decision mark or owned line in disguise passes:** a look-alike letter, markup such as bold, or an entity.
- **`reason` is refused.** A post that carries it ends `post/unknown`, so a session holding the older `review.md` can't edit until it restarts.
- **Lines already posted stay.** An item's old `Edited:` lines are plain text now; a status comment is rebuilt without them.

## How this was decided

- **2026-11-26.** PACT-115, Standard tier. The owner picked from the audit: keep, slim the scan, cut the six accident checks, no gitleaks, no security pair. The spec had two rounds of the spec pair. The lead relayed the owner's answer on the scan's floor, and confirmed the build's pick on encoded hidden characters, flagged for the owner. At Test, after a high finding, the lead picked a run of the security pair on the scan, flagged for the owner.
- **2026-12-23.** PACT-401: the scan's names and its one npm package are written as PACT-294 left them.
- **2026-12-24.** PACT-304: `owner/repo`, which refused a repo the login or the pinned owner doesn't own, goes on the owner's word. `owner/github` compares GitHub's answer with the owner the post names.
