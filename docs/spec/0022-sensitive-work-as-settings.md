# Spec: sensitive work as settings

Status: approved to build (Standard tier, `PACT-155`). Counts once on `main`.

- **Business driver:** the owner's ask: the sensitive labels are tuned in
  Scriptorium, and saving them must not freeze a copy of the policy's wording.
- **Trade-off:** maintainability (one copy of the wording, in `pact/rules.md`)
  over flexibility (the key can't reword the policy; an edit to the
  `sensitive` part still can).

## S1 The key

`~/.pact/config.json` takes a top-level `sensitive` key; `schema` stays 1.

```json
"sensitive": { "items": ["auth", "payments"], "tier": "Thorough", "plan": "planning model, high", "build": "executor model, medium", "stage": "Test" }
```

- `items`, `tier`, `plan` and `build` are required. `tier` is the tier's name.
- `stage` names the stage that offers the security pair once more when the
  route wasn't taken. Left out, it is Test. The Level 1 and Level 2 presets
  make that offer at Build.
- A project's `.claude/pact-config.json` can't set it.

## S2 The wording and the renderer

- `pact/rules.md` keeps its readable default sentence. `fillSensitive` in
  `gate/shared.mjs` finds the pact's own list with its route, and its stage,
  puts the person's in their place and wraps the paragraph at 77 columns. If
  either isn't there exactly once, the render refuses.
- The renderer, the builder and the Scriptorium page share that function.
- The renderer checks the key's shape and lengths as the page does: 1 to 20
  labels, each one line of at most 60 characters with no comma, colon or bar;
  `plan` and `build` each a model and an effort. There is no other guard.

## S3 Configurations saved before the key

| Saved file | What happens |
| --- | --- |
| An edit to `sensitive`, no key | Renders as it did. For `replace`, the dry run warns that the text is the person's own copy |
| The key and `add-after` | The filled part, then the added text |
| The key and `replace` or `remove` | Refused |
| `builder.json` | Unchanged: it holds `sensitive` as data |

Nothing rewrites a person's file. A save from a rebuilt page writes the key.

## S4 Scriptorium, the default and the dry run

- The page and `builder/default-config.mjs` write the key in place of
  `blocks/sensitive.md`, only when the filled part differs from the pact's.
- The renderer prints `SENSITIVE set`, and `WARN: SECURITY DEFAULTS` names
  `sensitive` when the key is set, as it does for an edit.

## S5 Acceptance claims

- **C1.** With no configuration, the rendered rules are byte for byte what they
  were at `ab6c23b4`, and so is the `sensitive` paragraph of the default
  configuration and the six presets.
- **C2.** An edit to `sensitive` saved before the key renders the same text, and
  its dry run passes with the new warning.
- **C3.** A reworded policy sentence in `pact/rules.md` reaches a configuration
  with its own labels, with no file of the person's touched.
- **C4.** A save from the page with other labels writes the key and no
  `blocks/sensitive.md`, and the rules for Claude, Codex and Antigravity carry
  the labels.
- **C5.** The renderer refuses a key of the wrong shape or length, and the key
  beside `replace`. `WARN: SECURITY DEFAULTS` names `sensitive` when it is set.
- **C6.** CI's three jobs pass on the reviewed head.

## S6 Needs a human, and rollback

- The merge and the install's apply are the owner's. After the install, a person
  with an old edit rebuilds their Scriptorium page and saves once to move to the
  key. Until then their configuration works as it did.
- Rollback: revert the PR. An older pact refuses the key: take it out of
  `config.json`, or save again from the older page.
