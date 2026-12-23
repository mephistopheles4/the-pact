# `coverage`, the coverage hint

`coverage` is an opt-in pact tool. For one security finding it asks a decision model whether the project's threat model already covers it, and prints a hint. **The hint is advisory.** It rules nothing, changes no severity or disposition, and a control that failed is never covered. The reasons are in [ADR 0178](adr/0178-the-coverage-hint-is-advisory-and-local-by-default.md).

<!-- toc -->

- [Turning it on](#turning-it-on)
- [What it sends, and where](#what-it-sends-and-where)
- [The key](#the-key)
- [TypeSafe's terms](#typesafes-terms)
- [Using it](#using-it)
  - [Whether it works](#whether-it-works)
  - [Which threat model it reads](#which-threat-model-it-reads)
  - [How it scores](#how-it-scores)
- [The entries file](#the-entries-file)
- [The log](#the-log)
- [Turning it off](#turning-it-off)

<!-- /toc -->

## Turning it on

Two choices, each its own. In Scriptorium, tick `coverage` under the tools and pick a model under **Install a decision-one model**; or write them in `~/.pact/config.json`, then apply the install.

The commands here are for a POSIX shell. In PowerShell, write each script's path in quotes from `$HOME`: `"$HOME/.pact/tools/clef.mjs"` and `"$HOME/.pact/tools/coverage.mjs"`.

| Model | `~/.pact/config.json` | What else to do |
| --- | --- | --- |
| Clef Flash, the default | `"tools": ["clef", "coverage"]`, `"decision-model": "clef-flash"` | `node ~/.pact/tools/clef.mjs setup`, then the same with `--yes` ([clef.md](clef.md)) |
| Clef Full | `"tools": ["clef", "coverage"]`, `"decision-model": "clef-full"` | `node ~/.pact/tools/clef.mjs setup --variant full`, then the same with `--yes` |
| Jev | `"tools": ["coverage"]`, `"decision-model": "jev"` | read [TypeSafe's terms](#typesafes-terms), set the key, list the repos |

With no `decision-model` key the tool asks the local Clef, whichever variant is set up. With a variant named, the other never answers for it (`unavailable (clef-variant)`). The tool reads `decision-model` at each run, so a change needs no install; a project configuration can't set it.

## What it sends, and where

| Model | Leaves the machine |
| --- | --- |
| Clef | Nothing. Requests go straight to `127.0.0.1`, never through a proxy the environment names. |
| Jev, for a listed repo only | The finding's headline and evidence, and the entries file's `entries` and `scope` maps, to `https://api.typesafe.ai/v1/systemone`. No diff, spec or source path, unless the finding's own text holds one. |

**The repo list** is `~/.pact/coverage.json`: `{"jev_repos": ["<owner>/<name>"]}`. The tool reads the repo from `origin` in the folder it is given; a repo not on the list is refused (`coverage/not-listed`) and nothing is sent. A clone whose `origin` names a listed repo is sent as that repo, and so is a finding passed with another listed repo's folder.

**Before a Jev request** the tool refuses a secret-named environment variable's value, a hidden character, your home folder and your user name (`coverage/secret`, `coverage/personal`). Your user name counts only as a whole word: `dev` stops `dev's`, not `developer`. It reads the text as written, so an encoded secret, private code or tracker text goes through. Read the finding as you would before posting it. A cloud session sends nothing, and neither does one with `NODE_TLS_REJECT_UNAUTHORIZED=0`. That variable is the only certificate setting the tool checks. It does not look for a proxy or an added certificate authority: any proxy or gateway holding a certificate authority Node trusts reads the key and the findings. Node can come to trust one through `NODE_EXTRA_CA_CERTS`, the system store (`--use-system-ca`, `NODE_USE_SYSTEM_CA`) or OpenSSL's (`--use-openssl-ca` with `SSL_CERT_FILE`), among others.

## The key

Jev reads `TYPESAFE_API_KEY` from the environment, and sends it only in the request's `Authorization` header. Set it in your own user environment or user-scope settings, only on a machine where you work a listed repo. Never put it in a file inside a repo: not a project's settings or `.env`. Every session started with that environment can read it. If it may have leaked, revoke it in your TypeSafe account and unset it.

## TypeSafe's terms

Read from TypeSafe's own pages on **2026-11-27**; they may have changed since. Check them yourself before listing a repo, in a browser: the site's terms bar automated access.

| Point | What the pages said |
| --- | --- |
| Training | Not on your data without your prior consent (Master Customer Agreement 4.1, updated 2026-09-23). It also takes a perpetual licence to derive "Telemetry" (classifications, metrics, learnings) from your data, usable without restriction, including to improve the service (4.1, 4.3). The help center says telemetry holds no input content; the agreement's definition, as read, states no such exclusion. |
| Retention | No fixed period or maximum: "as long as reasonably necessary". Zero data retention exists; the help center says it is free to every organization on request, other official pages say enterprise only. |
| Sharing | Service providers and subprocessors (AWS stores and processes live requests; other compute and network providers are listed), legal disclosure, and abuse reports. No sale. Processed in the United States. |
| Deletion | No single request or date range can be deleted. Zero data retention can be applied to past data by support request. The Data Processing Agreement, as read, has no deletion or return clause. |

**Before listing a repo, get zero data retention confirmed in writing.** Nothing enforces this: once a repo is listed and the key is set, its findings are sent.

**Read them again** when the model name an answer reports changes, or by 2027-11-27, whichever comes first.

**Publish no figures about Jev.** The terms forbid publishing benchmarks of it, so post no totals from the log or from a calibration anywhere public. One hint in a round comment isn't one.

Pages: `typesafe.ai/legal/mca`, `/legal/data-processing`, `/legal/privacy-policy` and `/legal/acceptable-use-policy`, `trust.typesafe.ai/subprocessors`, and the retention and deletion articles at `help.typesafe.ai`.

## Using it

Run it from a scratch folder outside every repo. In a POSIX shell:

```bash
node ~/.pact/tools/coverage.mjs status
node ~/.pact/tools/coverage.mjs ask --finding finding.txt --repo-dir <repo folder> --base <ref> [--model <path>] [--ref <issue>/<round>/<finding>]
node ~/.pact/tools/coverage.mjs entries --repo-dir <repo folder> --base <ref> [--model <path>]
```

In PowerShell, write the script as `"$HOME/.pact/tools/coverage.mjs"`.

- `ask` reads the finding file (the headline, then the evidence, at most 8,000 characters) and the project's entries at the base: `docs/threat-entries.json`, else a draft from [its threat model](#which-threat-model-it-reads). It prints a line of numbers for the session, the hint line, and a result line.
- `entries` prints that draft, to edit into `docs/threat-entries.json` ([the entries file](#the-entries-file)). It sends nothing. `coverage.mjs entries <file>` drafts from a threat model that isn't committed yet.
- `status` shows [whether the hint works](#whether-it-works).

| Hint | Means |
| --- | --- |
| `likely covered by …` | an entry or an out-of-scope paragraph scored above 0.75 |
| `unsure: …` | the highest score is from 0.5 to 0.75 |
| `no entry found` | nothing reached 0.5 |
| `unavailable (<word>)` | no answer could be used (exit 1) |

A `REFUSED coverage/<word>` line (exit 2) says why nothing was asked, and the `NEXT:` line after it what to do instead. A request over 30,000 characters is refused (`coverage/size`), on every model.

A long finding that is mostly code can come back `unavailable (status-502)` from a local Clef while still under that limit: the model counts tokens, and code takes more of them. Shorten the evidence and ask again.

### Whether it works

`status` prints the model and whether it is ready (for Jev, also whether the key is set and the listed repos), the real questions by project, from the log, and three test findings with known answers. The three are clear cases: the hint can still miss a covered finding, so "no entry found" proves nothing.

It starts a local Clef that is set up and stopped, and takes seconds, or minutes on a CPU. It writes no log line, and with Jev it asks nothing. It exits 1 when a test finding comes out wrong or gets no answer.

| It says | Do |
| --- | --- |
| a project's last question found no threat model | Ask again with `--model`, or write one with `/pact:inscribe` (`pact-inscribe` in Codex and Antigravity) |
| … a threat model it could not read | The log's last line for the project names the file, as `source`. If that isn't its threat model, ask again with `--model`, or write one with `/pact:inscribe`. If it is, run `entries`: its refusal names what to change |
| … a threat model or entries file it could not read | Run `ask` again: its refusal names what is wrong in `docs/threat-entries.json`, or in the draft made from the threat model |
| test findings wrong (`known-answers`) | Don't rely on the hint |
| `clef-not-set-up` | Run Clef's `setup` ([clef.md](clef.md)) |
| `clef-missing` | Add `clef` to the tools list and apply the install |
| `clef-variant` | Set up the variant `decision-model` names, or change `decision-model` |
| any other word | Run it again, then see Clef's own `status` ([clef.md](clef.md)) |

"The last question" is the last one that shows whether the threat model was reached. A question refused for another reason, such as its size, or left unanswered doesn't count.

### Which threat model it reads

`ask` reads `docs/threat-entries.json` when the base holds it, and then ignores `--model`. Otherwise, and always for `entries`, it reads:

1. The file `--model <path>` names, when it is given, and no other. The path is from the repo's root, with `/` between folders and at most 180 characters. One the base lacks is refused.
2. `docs/threat-model.md`.
3. The only file named `threat-model.md` in any folder, in any letter case, with `-`, `_`, a space or nothing between the words.
4. With no such file, the only Markdown file whose name holds "threat" and then "model", in any letter case, with anything around them, such as `THREAT_MODELING.md` or `payments-threat-model-v2.md`. A name that opens with a number, a date or `ADR-<number>` is passed over: it is a decision or a log about a threat model.

With no `--model`, the first of the others that the base holds is read. With none, or with more than one in step 3 or 4, the run is refused (`coverage/no-model`), and its `NEXT:` line says to name the file with `--model`. If the project has no threat model, put that refusal in the round once and skip the hint for its other findings. A threat model with no accepted class and no out-of-scope text is refused as `coverage/draft`.

### How it scores

Each entry gets two questions: does it name the attacker's step, and does it accept the harm where it happens? The entry's score is the lower answer. Each out-of-scope paragraph gets one question. The highest score decides, and a hint names at most three entries. [`coverage.test.mjs`](../gates/tests/coverage.test.mjs) holds the rule and the questions.

That is up to three requests, after up to a minute's wait for Clef to start, and the first that fails ends the run. The tool waits 60 s for each answer. A local Clef on a CPU [can take up to 3 minutes](clef.md#commands), so there the hint can end `unavailable (timeout)`.

## The entries file

`docs/threat-entries.json` is a project's reviewed list of what its threat model accepts. Commit it: `ask` reads it at `--base`, never from the working tree.

It is one JSON object, and any other key or shape is refused (`coverage/entries`):

| Key | Holds |
| --- | --- |
| `v` | `1` |
| `source` | Where the list came from, at most 200 characters. It is never sent |
| `entries` | A map of id to text, with 1 to 64 accepted risks |
| `scope` | A map of id to text, with 0 to 64 out-of-scope paragraphs |
| `from` | Optional. Maps the id of an entry or scope paragraph you split off to the draft id it came from. One id can't be on both sides |

An id is 1 to 48 of `a-z`, `0-9` and `_`. A text is 1 to 4,000 characters.

**What the draft takes as accepted risks.** It reads the first heading that holds "accepted threat classes" or "accepted risks", and makes an entry of each top-level bullet under it. With no such heading, one that reads only "Accepted" does, or a paragraph "Accepted:" for the list right after it. There a numbered item counts as a bullet does, and in a section with no list each paragraph is an entry. A bold lead becomes the entry's id. Without one, the id is `accepted_<n>`, its place in the section. Two entries with the same id are refused (`coverage/draft`).

**What it takes as out of scope.** Outside the accepted risks, each of these becomes an entry, `out_of_scope_<n>`, and a scope paragraph, `out_<n>`:

- A paragraph or top-level list item that says "out of scope".
- Under a heading "Scope", numbered or not, a paragraph's text from a bold **Out:** to the next bold label that ends in a colon, or the paragraph's end.
- Each item of the list right after a paragraph that reads only "Out of scope:", or after a bold **Out:** whose text is empty or ends in a colon.
- Under a heading that reads only "Out of scope", each paragraph and top-level list item, but not those under an "In scope" heading inside it.

Fenced blocks are skipped.

**Split the draft.** Name one source of harm per entry, and one excluded thing per paragraph. A broad entry claims findings it shouldn't, and a long scope paragraph gives unsure answers. Split an out-of-scope paragraph in both maps, with matching ids: `out_1_a` in `scope` and `out_of_scope_1_a` in `entries`. A hint names the second.

## The log

Each `ask` appends one line to `<Claude home>/pact-coverage/log.jsonl`: the time, the `--ref`, a hash of the finding, the repo, the entries' source, the model, the scores and the outcome. `status` counts these lines, but for those whose `--ref` starts with `known-answer-check/`. The log never holds the finding's text, an entry's text or the key. At 1 MB it becomes `log.1.jsonl`, replacing the older one. No install writes or deletes that folder.

## Turning it off

Take `coverage` off the tools list and apply the install. With Jev, also unset `TYPESAFE_API_KEY` and revoke the key if it may have leaked. Delete `<Claude home>/pact-coverage/` by hand if you want the log gone. Findings already sent to TypeSafe can't be taken back one by one. Before installing a pact version from before `coverage`, take `decision-model` out of `~/.pact/config.json`: that installer refuses the key.
