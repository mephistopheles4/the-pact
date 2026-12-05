# 2026-12-04: a session sends a refused post again by itself (`PACT-164`)

When GitHub refuses a post or an edit, the poster now says nothing landed and why, and the session fixes it and sends it again without asking the owner. After a timeout, a dropped connection or a server error, the session still looks first, then may try once more.

- **The poster:** `pact/tools/poster.mjs` tells the two apart by the status in `gh`'s error line. The decision is in [ADR 0185](../adr/0185-a-refused-post-is-fixed-and-sent-again-without-the-owner.md).
- **The pact text:** `review.md`'s Posting section keeps a failed post's two files until the second try is done. Before, it had them deleted at once, which left nothing to send.
- **Regenerated outputs:** `builder/scriptorium.html` and `cloud-sessions/`. After the merge, the owner installs from the dry run and pastes the updated `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field.

**Rolling back:** revert the merge, rerun `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, reinstall from the dry run, and paste the reverted wrapper into the cloud environment's setup field.

## Record

- Issue: `PACT-164`, with the owner's ask and the Test record
