# The page build imports the renderer's settings

PACT-450, the second of two pull requests ([ADR 0238](../adr/0238-each-shared-list-has-one-home.md)). `builder/build.mts` imports the lists, settings and templates it puts in the Scriptorium page. Before, it read `gates/render-core.mjs` as text and matched each one with a pattern, so a harmless change of layout there stopped the build. The page's data is the same, byte for byte.

- **Moved to `gates/shared.mts`:** the agents' names and efforts, the retired settings, the usage pause's default and the auto-compact window's numbers. ADR 0238 names the copies the page's own scripts still keep. The installer's patterns for the renderer's lines also have some of these names written in.
- **Gone with the readers:** the tests that planted another layout, and the halves of tests that compared two copies. The expected values stay written out.
- **The check for a second copy** now also catches a list imported and then exported.

## Record

- PACT-450: the plan, the reviews and the Test record.
