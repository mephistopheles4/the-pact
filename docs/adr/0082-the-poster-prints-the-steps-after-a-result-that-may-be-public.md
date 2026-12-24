# The poster prints the steps after a result that may be public

On exits 1, 2 and 3, and on exit 4 when a package is missing, the poster prints a fixed `NEXT:` line above its `RESULT:` line, saying what a session does next.

## Why

- **The tool's own output is the one place a session is sure to read.** The reference page `docs/poster.md` is not installed, so a session in another project could retry after a failure and post a duplicate.
- **A refusal that names only a rule leaves the session to find the page.** Command-line practice says an error should say what to do next.
- **The rules file stays short.** A clause in the rules text would repeat what the tool already knows (the page and the login).

## What the line says

- **Exit 1:** the post landed and must not be posted again. It says what the address below it is: the post's link, the page only (the id was never read), or, on a mismatch, the link and the fields named above.
- **Exit 3, refused:** GitHub refused the post, so nothing landed. Fix it and post again, with no word from the owner.
- **Exit 3, no clear answer:** the post may have landed. Look at the named page for a post by the named login. If it is there, never post it again. If it isn't, post once more, with no word from the owner. If the session can't tell, or this was that second try, it tells the owner and doesn't post ([ADR 0185](0185-a-refused-post-is-fixed-and-sent-again-without-the-owner.md)).
- **Exit 2:** nothing was sent. One line for each rule refused (an unknown option's line also stands for a missing `--post`), above the `RESULT:` line and after any `NOTE:` line, saying what to do instead. The cleaner does the same for its refusals.
- **Exit 4:** a line only when an npm package the scan needs would not load.
- **An edit** has its own lines for exits 1 and 3.

On exit 2 each line is a constant keyed by rule. It holds no text from the body, a title, a path or an argument, so a refusal prints nothing a session could not see before it sent.

On exits 1 and 3 the line holds fixed words, the page the poster knew before it sent, and the login it checked before it sent: never text from `gh`'s answers or error line, the body, a title or a label. The login is set only after every owner check, so a failure can't print an unchecked value.

## What stays

The `RESULT:` line is last, so nothing that reads it breaks. Exit 0 prints no `NEXT:` line. The poster never retries.

## What was weighed

- **The page on the `RESULT: failed` line.** Not taken: it changes a result line that is read by its form. A separate line is removed without touching it.
- **A lookup command per surface in the output.** Not taken: it repeats the page's commands in the code and grows the output; the "can't tell" branch covers a session that can't look.

## How this was decided

- **#294,** for exits 1 and 3.
- **PACT-52,** for exit 2.
- **2026-12-23.** PACT-403: the page folds in ADR 0167, which gave exit 2 its lines, and ADR 0185, which split exit 3 and lets a session post once more without the owner. Since ADR 0167, the `owner/` and `as/` rules have lines too, and exit 4 has one for a missing package.
- **2026-12-23.** PACT-408: the reasons for exit 2's lines moved here from ADR 0167, which is deleted.
