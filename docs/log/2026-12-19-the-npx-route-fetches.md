# The npx route fetches the pact's packages

PACT-302. Since the pact carries npm packages, a fresh machine's dry run refuses with `deps-not-cached` until `--fetch` lets npm fetch them. The release bootstrap took no `--fetch`, so `npx github:mephistopheles4/the-pact#semver:^1 --default` stopped there, and the refusal's next step named an option the command refused. A run from a local stand-in tag, in a throwaway home with an empty npm cache, showed it.

- **The bootstrap** takes `--fetch` once and passes it to the clone's dry run on the default choice. `--apply` is still refused.
- **The refusal's next step,** in a run the bootstrap started (one with `--release`), names the npx command with `--fetch`, the same `--release` and any `--home`. A clone run keeps the old line.
- **The site's** install page runs the first dry run with `--fetch`, and the configuration page says what to do at `deps-not-cached`.

Only releases cut after this change carry it: npx runs the highest stable tag's bootstrap.

## Record

- PACT-302: the stand-in test, the spec comment, and the Test record.
