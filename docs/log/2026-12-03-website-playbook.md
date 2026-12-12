# 2026-12-03: the Website playbook ships by default (`PACT-160`)

The pact ships a third playbook, Website, for designing or redesigning a website, page or section with its copy and metadata. App screens and bugs stay with Software Delivery.

- **The playbook:** `pact/workflows/website.md` has four stages: Design, Build, Check and Ship. The owner says yes to a sketch before any page code. Check reads the built site, and when a form, analytics, a tracker or an embed changes, it also asks what the page collects, where that goes and whether the privacy page is still true.
- **The sensitive route:** every cell points to Software Delivery for that part, so the playbook has no security lenses or spec stage of its own.
- **The routing table:** the rules file gains one row, and the builder's default playbooks gain the same playbook (`WEBSITE_GRAPH` in `builder/parts.mjs`).
- **The trade-off:** Check offers `behaviour-lens` on every build and `integrity-lens` at standard and above, so a Quick change runs one lens of the QA pair. The builder warns about half a pair on a `coding` playbook. This one is `general`, as Social Media Post is, so a default build has no warning; `kind` changes nothing else.
- **Who gets it:** an install whose configuration replaces the `workflow` part keeps its own routing table. It gets the playbook file, and no row points to it until the owner adds one.
- **Regenerated outputs:** `builder/scriptorium.html` and `cloud-sessions/`. After the merge, the owner installs from the dry run and pastes the updated `cloud-sessions/cloud-setup-wrapper.sh` into the cloud environment's setup field.

**Rolling back:** revert the merge, rerun `node builder/build.mjs` and `node cloud-sessions/gen.mjs`, reinstall from the dry run, and paste the reverted wrapper into the cloud environment's setup field.

## Record

- Issue: `PACT-160`, with the owner's ask and the tier pick
- The playbook system it uses: [spec 0020](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0020-multi-workflow-playbook.md)
