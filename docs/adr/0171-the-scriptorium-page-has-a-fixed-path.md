# The Scriptorium page has a fixed path in the pact folder

With no `--out`, `build.mts --builder <file>` writes the page to `~/.pact/scriptorium.html`, making the folder if it is missing and replacing the page already there. No environment variable moves it.

- **One path is let in.** The default path is let past the Claude-folder, pact-folder and new-file refusals, and no other. It must be a plain file when it exists: `lstat` sees a link, a folder or anything else there and refuses. The clone, builder-kit, builder-file and git-work-tree refusals hold for it.
- **`--out` keeps every refusal.** Given `--out`, a page goes only to a new file outside this clone, the kit, the Claude home, any `.claude` or `.pact` folder and any git work tree, written with `wx`. Naming the fixed path in `--out` is refused like any other path in the pact folder.
- **A replace is a rename.** The page is written to a temporary file in the same folder, then renamed over the old one. A failed write leaves the old page whole, and a link planted after the check is replaced by the rename, never followed. The previous page is not kept.
- **The install neither writes nor deletes it.** It is not in the install's copy set, which puts a page in the builder kit, and no record or rollback manifest lists it.

## Why

- **A page in a new temporary folder was easy to lose and left a folder behind each run.** The owner wants one place to open it from.
- **A commit can't publish it there.** The path is checked to be outside any git work tree, so the reason for the `--out` rule, that a page carries the person's lists and a commit would publish them, does not apply to it.

## What it costs

Safety against interaction: "never write in the pact folder" has one exception, a single file the builder owns.

The page holds the person's lists in plain text, as the builder file beside it does, and what [ADR 0174](0174-the-scriptorium-page-shows-the-harnesses-and-lives-in-the-pact-folder.md) added on harnesses. It stays on the machine.

## How this was decided

- **PACT-96,** the owner's choice, with the path in the Claude home.
- **2026-12-23.** PACT-403: the page takes the path in the pact folder, where ADR 0174 moved it, and its file is renamed to match.
