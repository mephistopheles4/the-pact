# 2027-01-01: the gate's tests ask a stand-in, not a program (`PACT-517`)

Most of the gate's tests check the pact's own decisions, but many started git, node or the installer to do it. Those tests now call the code in their own process and hand it a stand-in for the program.

- **A list of files that may start a program.** `gates/testlint/program-files.txt` names them. Any other test that starts one is refused, by the lint and again while it runs. A listed file that starts none fails too, so the list only shrinks.
- **One stand-in for git,** `gates/tests/git-stand-in.mts`. It serves the cleaner's tests and the release bootstrap's. It throws on anything it has no model of, and `cleaner-git.test.mts` puts the same questions to it and to real git and compares the answers.
- **The release bootstrap.** Its tests choose the tag or the commit from the stand-in's answers. Real git stays for an annotated tag, a branch with a tag's name, the clone of `main`, a home folder inside a work tree, and a planted git. The file's program starts on Linux went from 453 to 128; what is left is mostly those cases and the stub installs.
- **What ships changed in one place for this last step:** `main()` in `bin/pact.mjs` takes `startGit`, the function that starts git. No argument, setting or environment variable reaches it. Only code that imports the file can pass it, as it can `url` and `say`.
- **The renderer and the installer.** The builder and the tests call the renderer's check directly, four test files run their installs in the tests' own process, and those installs convert each script to plain JavaScript once.
- **Time:** the single steps save seconds to about two minutes added up over the files. The whole suite is not measurably shorter, because CI's machines differ by more than that. Two more steps, for the other install tests, were dropped for that reason.
- **Still real runs:** the installer as a program, the hooks, and each case that is about the program itself.

**Rolling back:** revert the merge. Nothing needs an install.

## Record

- Issue: `PACT-517`. It holds the plan, each Test round and the measurements. The lead dropped the two steps there, on the numbers in the comment that starts "In short. Steps 3 and 4".
