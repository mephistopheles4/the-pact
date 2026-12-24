# Changelog

## [1.2.0](https://github.com/mephistopheles4/the-pact/compare/v1.1.0...v1.2.0) (2026-12-24)


### Features

* **PACT-364:** see usage in the desktop apps through their own usage command ([#1002](https://github.com/mephistopheles4/the-pact/issues/1002)) ([3f1ef1d](https://github.com/mephistopheles4/the-pact/commit/3f1ef1df85b90d061d9d1d2430f33ccbf18499e0))
* **PACT-384:** name Antigravity's agent models in its rules ([#983](https://github.com/mephistopheles4/the-pact/issues/983)) ([c2c757a](https://github.com/mephistopheles4/the-pact/commit/c2c757a46990dfa80357441be966a904e849db3c))
* **PACT-391:** run the lenses at medium again, and the security pair at high ([#985](https://github.com/mephistopheles4/the-pact/issues/985)) ([039dee4](https://github.com/mephistopheles4/the-pact/commit/039dee48e5b92857f8aa58a1c995ba67b0f17f2a))
* **PACT-393:** install the latest main with one command, --main ([#992](https://github.com/mephistopheles4/the-pact/issues/992)) ([61f1fba](https://github.com/mephistopheles4/the-pact/commit/61f1fbae475a8e8374cda42590d830a02d1335b4))
* **PACT-393:** prepare each release as a draft once the gate is green ([#990](https://github.com/mephistopheles4/the-pact/issues/990)) ([58429f6](https://github.com/mephistopheles4/the-pact/commit/58429f6c4edce7c8aafa2ed67f389fb4105d20d7))


### Bug Fixes

* **PACT-323:** keep a stopped "Run it through" run from letting two runs overlap ([#995](https://github.com/mephistopheles4/the-pact/issues/995)) ([16350bd](https://github.com/mephistopheles4/the-pact/commit/16350bdb8e7ada9f14014e4c90f4cb30038589b6))
* **PACT-364:** only the five-hour limit speeds the usage check up ([#1005](https://github.com/mephistopheles4/the-pact/issues/1005)) ([5f7135f](https://github.com/mephistopheles4/the-pact/commit/5f7135ff0a13383d528a26a7e4baa4c4b31634fc))
* **PACT-380:** find each project's threat model, and show whether the coverage hint works ([#986](https://github.com/mephistopheles4/the-pact/issues/986)) ([536e199](https://github.com/mephistopheles4/the-pact/commit/536e1991d66d60df935bb8c00d55b31ce9e3ca47))
* **PACT-381:** clef's server port can't be taken before it binds, and run.json appears whole ([#996](https://github.com/mephistopheles4/the-pact/issues/996)) ([49ca38e](https://github.com/mephistopheles4/the-pact/commit/49ca38e19834e3ac9039ac2f2497a177ddd8c18d))
* **PACT-390:** Antigravity's poster rule takes the poster's path in quotes ([#1006](https://github.com/mephistopheles4/the-pact/issues/1006)) ([244ffb8](https://github.com/mephistopheles4/the-pact/commit/244ffb8b34d7c655dee23716c3b1121055151ce1))
* **PACT-396:** let the npx launcher open Scriptorium from a fresh clone ([#994](https://github.com/mephistopheles4/the-pact/issues/994)) ([a47a71b](https://github.com/mephistopheles4/the-pact/commit/a47a71b0af5991801e810f0251929e43d9e06762))

## [1.1.0](https://github.com/mephistopheles4/the-pact/compare/v1.0.0...v1.1.0) (2026-12-23)


### Features

* **PACT-238:** add npx bootstrap, Prompt line, and @mephistopheles4/the-pact package (T3) ([#971](https://github.com/mephistopheles4/the-pact/issues/971)) ([89bfe38](https://github.com/mephistopheles4/the-pact/commit/89bfe3826a52074945cbc68b40b65080edea6abc))
* **PACT-238:** add release-please, pr-title gate, and CHANGELOG exclusions (T2) ([#965](https://github.com/mephistopheles4/the-pact/issues/965)) ([6ced266](https://github.com/mephistopheles4/the-pact/commit/6ced266152145459b1bb87e2c356280600f7a26e))
* **PACT-238:** add staged OIDC npm publish workflow (T4) ([#973](https://github.com/mephistopheles4/the-pact/issues/973)) ([668a141](https://github.com/mephistopheles4/the-pact/commit/668a141a09ae9871dc6111a5c2badd99cf96283f))
* **PACT-238:** npx installs the newest release; publish to npm once ([#976](https://github.com/mephistopheles4/the-pact/issues/976)) ([76d6820](https://github.com/mephistopheles4/the-pact/commit/76d682085ca7401b98f6288991a58d2520830fa5))
* **PACT-360:** wire compact-handoff hook across Codex and Antigravity ([#969](https://github.com/mephistopheles4/the-pact/issues/969)) ([c3fb7bc](https://github.com/mephistopheles4/the-pact/commit/c3fb7bc2ab10d8589535b91040bcb6f0368ac632))
* **PACT-370:** write Antigravity allow rules to config.json and settings.json ([#966](https://github.com/mephistopheles4/the-pact/issues/966)) ([44b4ed4](https://github.com/mephistopheles4/the-pact/commit/44b4ed4a0a750668804d866f41e3b5821f2bdc03))
* **PACT-374:** move the sensitive work list to the workflow files ([#975](https://github.com/mephistopheles4/the-pact/issues/975)) ([af33432](https://github.com/mephistopheles4/the-pact/commit/af33432b1c350e2df7b806f528421633e5a6c77c))
* **PACT-375:** cut the setup offer and two repeated sentences from the rules ([#978](https://github.com/mephistopheles4/the-pact/issues/978)) ([10e6e7a](https://github.com/mephistopheles4/the-pact/commit/10e6e7a0e26a7428c339817a46bd6225c9d1c30e))
* **PACT-376:** give each harness its own build model and effort ([#982](https://github.com/mephistopheles4/the-pact/issues/982)) ([9d89b6d](https://github.com/mephistopheles4/the-pact/commit/9d89b6d30deee511b3e7c81d986d624dca981d44))
* **PACT-377:** give the agent work at every workflow stage and let sessions run augur ([#979](https://github.com/mephistopheles4/the-pact/issues/979)) ([9968164](https://github.com/mephistopheles4/the-pact/commit/99681649594ac01cfb8ff6698aeff0a1b9b12895))
* **PACT-382:** load the rules by situation and stop them contradicting each other ([#981](https://github.com/mephistopheles4/the-pact/issues/981)) ([60b6003](https://github.com/mephistopheles4/the-pact/commit/60b60036d2f67457b367c461110c26ecab12b4ea))


### Bug Fixes

* **PACT-372:** accept parentheses inside quotes in Antigravity allow rules ([#970](https://github.com/mephistopheles4/the-pact/issues/970)) ([ae492f0](https://github.com/mephistopheles4/the-pact/commit/ae492f0ac05a4e60e0928b4628b5a00dec4bbef4))
* **PACT-373:** remove Easy asks and scope install rules to the pact ([#972](https://github.com/mephistopheles4/the-pact/issues/972)) ([d8c06c3](https://github.com/mephistopheles4/the-pact/commit/d8c06c34b4af149aadefaf57687a5ac44cc4fc1a))
* **PACT-383:** give the website build the fixed domutils ([#980](https://github.com/mephistopheles4/the-pact/issues/980)) ([79c6c09](https://github.com/mephistopheles4/the-pact/commit/79c6c0909f86c825be1f3599b9e8786da461449c))
