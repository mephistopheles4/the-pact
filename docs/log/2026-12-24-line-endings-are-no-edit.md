# A change of line endings is no edit

PACT-446. A clone made with `core.autocrlf=true` holds a team's committed `.claude/rules/pact-project.md` with CRLF line endings. The next project install compared its bytes with the recorded hash and refused it as edited.

- **The comparison:** a file is unedited when its bytes have the recorded hash, or have it once each CRLF is read as LF. `lineFeeds` in `gates/shared.mjs` does the reading. A real edit is still refused, in a converted file too.
- **The home install** compared the same way, so a home folder kept in git hit the same fault: every pact file read as drift, and a pact agent as the person's own. Its plan now uses the same reading.
- **Your own files:** the renderer refused any carriage return, so a converted `.claude/pact-config.json` stopped the install as well. It now reads CRLF as LF in every configuration and block file, and the builder page agrees. A carriage return in the middle of a line is still refused.
- **Still exact:** the rendered hash an apply is bound to, the check after each write, and the backup's hashes. The apply writes a converted file back with LF.

**Rolling back:** revert the merge commit and install. No file or record changed its format.

## Record

- PACT-446: the spec and the Test record.
- PACT-443: where a reviewer found the fault.
