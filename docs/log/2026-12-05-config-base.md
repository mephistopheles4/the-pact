# 2026-12-05: a configuration can take the pact's default as its base (`PACT-169`)

A Scriptorium save wrote the default's cost limits and tiers into the owner's own blocks, though the owner hadn't changed them. The renderer used a person's `config.json` whole and never read the default beside it, so a save had to copy the default to keep it. When `PACT-162` changed the default's Hardening row, the owner's frozen copy kept the old one.

- **The `base` key:** `"base": "default"` in `~/.pact/config.json` makes a home install read the pact's default configuration beside the person's file. Each section the person's file leaves alone (an edited part by its mark, the `sensitive` key, a workflow by its id) comes from the default, with its block read from the default's folder. The person's edits for a mark replace all the default's for it, whatever their op. Without the key, the person's file is used whole, as before. The default file may hold only `schema`, `sensitive`, `edits` and `workflows` to be a base.
- **The install sees the default:** with a base, the digest, the install record and the "changed since the last install" check take the default's file and blocks, so a change to the default shows as CHANGED in the dry run. The Configuration block names the base and each section's source, and the security-defaults line names each part with `(default)` where it comes from the base.
- **A frozen copy is named:** with or without a base, a person's replace block that is byte for byte the default's for that part gets a dry-run `NOTE`, since it keeps the default's later changes out.
- **The Scriptorium saves against the default:** a save writes `"base": "default"` and only the sections whose text differs from the default configuration's, so an untouched part follows the default. A part the default edits that the owner sets back to the pact's text is saved as a `replace` holding that text. `builder.json` holds `base` and only the parts that differ from the default's; it and `config.json` are kept as `.bak` before a save writes over them. Beside Save, the page lists each section that differs from the default, and after a save it names each section the folder's old configuration set that now follows the default. A copy of an older default can't be told from an edit, and stays one.
- **Refused:** `base` with any value but `default`, `base` where the render reads no default (a home render without its default folder), a default file holding another key, and a missing default under `base`. A project install reads only the home file's values, so `base` changes nothing there.

**Rolling back:** an older pact refuses `base` as an unknown key. Restore `config.json.bak` and `builder.json.bak` from the last save, or take the key out of `config.json` and copy back any default section you want as a `replace` edit: with the key gone, the file is used whole again.

## Record

- Issue: `PACT-169`
- Spec r2, its review round and the Test record: comments on `PACT-169`
