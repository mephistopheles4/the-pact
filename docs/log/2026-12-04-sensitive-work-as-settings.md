# 2026-12-04: sensitive work is saved as settings (`PACT-155`)

The sensitive labels and the route are now data in `~/.pact/config.json`, under a `sensitive` key. Scriptorium used to save them inside a full copy of the policy's wording, `blocks/sensitive.md`, so a later change to the wording never reached anyone who had chosen their own labels.

- **One copy of the wording:** it lives in `pact/rules.md`. The renderer, the builder and the page fill a person's choices into it with one function, `fillSensitive` in `gate/shared.mjs`. `compileSensitive` and the default configuration's `blocks/sensitive.md` are gone.
- **Configurations saved before:** an edit to the `sensitive` part renders as it did. When it replaces the part, the dry run warns that the text is the person's own copy. Rebuilding the Scriptorium page and saving once moves the choices to the key.
- **The stage:** the key also names the stage that offers the security pair once more, since the Level 1 and Level 2 presets make that offer at Build.
- **The notice:** a rules file rendered with the key says so in one line under the configuration notice.
- **Reviews:** by the owner's word, relayed, no spec pair and no security pair ran.

**Rolling back:** revert the merge, rerun `node builder/default-config.mjs` and `node builder/build.mjs`, and reinstall from the dry run. An older pact refuses the `sensitive` key, so take it out of `~/.pact/config.json` first, or save again from the older page.

## Record

- Issue: `PACT-155`
- Spec: [0022](https://github.com/mephistopheles4/the-pact/blob/ea956b7ee75e31d6252c3f13e44441d1aee31fb9/docs/spec/0022-sensitive-work-as-settings.md)
