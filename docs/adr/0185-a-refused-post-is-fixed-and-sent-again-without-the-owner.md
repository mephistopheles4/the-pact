# A refused post is fixed and sent again without the owner

PACT-164. It amends the exit 3 bullet of [0082](0082-the-poster-prints-the-steps-after-a-result-that-may-be-public.md), which had a session post again only on the owner's word.

## Decision

- **GitHub refused the send** (a 4xx status): nothing landed. The poster says so, shows the reason, and the session fixes it and posts again by itself.
- **No clear answer** (a timeout, 408 included, a dropped connection or a 5xx): the session looks for the post first. If it isn't there, it posts once more by itself. If it can't tell, or the second try fails too, it tells the owner and doesn't post.
- **An edit** goes the same two ways.

## Why

- A refusal leaves nothing to duplicate, so asking the owner only held up the work.
- After an unclear answer, the look at the page is what prevents a duplicate. One second try keeps a session from posting in a loop.

## How it tells them apart

`gh api` writes the status at the end of its first error line, as `(HTTP 422)`. Any other shape counts as no clear answer, so a change in `gh`'s wording brings back the look and never skips it. The reason often sits only in the answer's `errors`, so the poster prints those through the same scan as `gh`'s own line, without the values they quote.

## What stays

Exit 3 and `RESULT: failed` cover both, so nothing that reads them breaks. The poster itself still never retries.
