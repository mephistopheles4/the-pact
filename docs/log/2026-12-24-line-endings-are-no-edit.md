# A change of line endings is no edit

PACT-446. A clone made with `core.autocrlf=true` holds a team's committed `.claude/rules/pact-project.md` with CRLF line endings. The next project install compared its bytes with the recorded hash and refused it as edited.

- **The comparison:** a file is unedited when its text matches the recorded hash with either line ending. `lineFeeds` in `gates/shared.mjs` reads CRLF as LF. A real edit is still refused, in a converted file too.
- **The home install** compared the same way, so a home folder kept in git hit the same fault: every pact file read as drift, and a pact agent as the person's own. Its plan now uses the same reading, both ways round, since the Windows guard launchers are written with CRLF.
- **Your own files:** the renderer refused any carriage return, so a converted `.claude/pact-config.json` stopped the install as well. It now reads CRLF as LF in every configuration and block file, and the builder page agrees. The size limits still count the file's own bytes. A carriage return with no line feed after it is still refused.
- **The agent gitconfig:** a converted one lost your own lines below the pact's marker at the next apply, since the marker wasn't found. The install and the guard now find it with either line ending.
- **Still exact:** the rendered hash an apply is bound to, the check after each write, and the backup's hashes. The apply writes the pact's own bytes back.

**A spec change:** the CRLF refusal was a default in the configuration's first spec (GitHub issue 53). A security read there asked for a carriage return to be refused, so that a reader sees what the model reads, and called CRLF a usability question.

**Rolling back:** revert the merge commit and install. No file or record changed its format.

## Record

- PACT-446: the spec, the spec change, the review and the Test record.
- PACT-443: where a reviewer found the fault.
