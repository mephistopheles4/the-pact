# `clef`, the local decision model's runner

`clef` is an opt-in pact tool. It runs Clef, a small local decision model, with a pinned `llama-server` build and a pinned model file, on your machine, with no Ollama. It serves one of two models at a time: Clef-Flash (`flash`, the default) or full Clef (`full`, a larger model). It is off by default. [Turn it on](#turn-it-on) puts `clef` on your tools list; the install copies one script, `~/.pact/tools/clef.mjs`, and setup fetches the rest.

The reasons behind the design are in [ADR 0200](adr/0200-clef-runs-from-a-pinned-llama-server-behind-a-supervisor.md). This page is for anyone who turns it on, and [Changing the pins](#changing-the-pins) is for whoever maintains it. Every command is `node ~/.pact/tools/clef.mjs <mode>`; below, `clef <mode>` is short for it.

<!-- toc -->

- [Platforms](#platforms)
- [What your machine needs](#what-your-machine-needs)
  - [On Linux](#on-linux)
  - [On Windows](#on-windows)
  - [On macOS](#on-macos)
- [Turn it on](#turn-it-on)
- [What it fetches](#what-it-fetches)
- [Example machines](#example-machines)
  - [A Windows x64 machine with a GPU](#a-windows-x64-machine-with-a-gpu)
  - [One-off runs on CPU](#one-off-runs-on-cpu)
- [Commands](#commands)
- [How a caller uses it](#how-a-caller-uses-it)
- [Things to know](#things-to-know)
- [When the supervisor dies](#when-the-supervisor-dies)
- [macOS](#macos)
- [Changing the pins](#changing-the-pins)
- [Turning it off and removing it](#turning-it-off-and-removing-it)

<!-- /toc -->

## Platforms

| Platform | Setup picks | Run with the real server | Not run |
| --- | --- | --- | --- |
| Windows x64 | Vulkan when it finds the loader, else CPU | CPU, in a [one-off run](#one-off-runs-on-cpu); Vulkan on the owner's [example machine](#a-windows-x64-machine-with-a-gpu) | Vulkan on any other machine |
| Windows arm64 | CPU | CPU, in a one-off run | Vulkan, which is not offered yet |
| Linux x64 (glibc) | Vulkan when it finds the loader, else CPU | CPU, in a one-off run | Vulkan |
| Linux arm64 (glibc) | CPU | CPU, in a one-off run | Vulkan, which is not offered yet |
| macOS arm64 (Apple Silicon) | Metal, or CPU with `--cpu` | None | Metal and CPU |
| macOS x64 (Intel) | CPU | CPU, in a one-off run without `-nr`, an argument CPU builds now get ([why](#changing-the-pins)) | The current arguments |

`setpriv` is a program from util-linux; `ls /usr/bin/setpriv` shows whether you have it. Without it Clef uses [the keeper](#when-the-supervisor-dies) to end the server, and setup needs nothing more from you.

No CI job serves the model: CI tests the tool with a stub. The one run of a real server is `gate-macos`'s [smoke step](agents/gate-tests.md#running-the-gates-tests), which starts the pinned macOS build with `--version` and loads nothing. Setup refuses any other system, and a Linux without glibc (Alpine and other musl systems), with `clef-platform`.

## What your machine needs

- **Disk:** about 7.6 GB free for `flash` and 22 GB for `full`, on the drive that holds your Claude home folder ([what it fetches](#what-it-fetches)).
- **Memory:** 16 GB of RAM for `flash`. In the [one-off runs](#one-off-runs-on-cpu) on 15 and 16 GB machines the server peaked at 5.1 to 6.7 GiB, with the arguments of that time. `full` is unmeasured.
- **Node 24 or later, built for your CPU.** `node -p "process.version + ' ' + process.arch"` shows both. An x64 node on an arm64 Windows machine, or under Rosetta on Apple Silicon, picks an x64 CPU build, which runs emulated; use an arm64 node.
- **The system libraries** for your platform, below. No download holds them.

### On Linux

| Needs | x64 | arm64 | Does setup check it? |
| --- | --- | --- | --- |
| glibc | 2.34 or newer | 2.38 or newer: Ubuntu 24.04 or Debian 13 or later (Ubuntu 22.04 is refused) | Yes |
| `libstdc++.so.6` | `GLIBCXX_3.4.30` and `CXXABI_1.3.13` | `GLIBCXX_3.4.32` and `CXXABI_1.3.15` | No |
| `libgcc_s.so.1` | `GCC_3.4` | `GCC_3.0` | No |
| `libgomp.so.1` | `GOMP_4.5` | `GOMP_4.5` | No |
| OpenSSL 3: `libssl.so.3` and `libcrypto.so.3` | `OPENSSL_3.0.0` | `OPENSSL_3.0.0` | No |
| `libvulkan.so.1` | For the Vulkan build only | Not used | It picks Vulkan when it finds it in `/usr/lib`, `/usr/lib64`, `/usr/lib/x86_64-linux-gnu` or `/lib/x86_64-linux-gnu`, and nowhere else |

Check glibc with `ldd --version`. Then find the libraries:

```sh
/sbin/ldconfig -p | grep -E 'libssl\.so\.3|libcrypto\.so\.3|libstdc\+\+\.so\.6|libgcc_s\.so\.1|libgomp\.so\.1'
```

All five should be listed, for your CPU. To check a version floor, search the file that command names. For `libstdc++`, with your path:

```sh
grep -ao 'GLIBCXX_3\.4\.[0-9]*' /path/to/libstdc++.so.6 | sort -Vu | tail -n 1
grep -ao 'CXXABI_1\.3\.[0-9]*' /path/to/libstdc++.so.6 | sort -Vu | tail -n 1
```

Do the same with `'GCC_[0-9][0-9.]*'` on `libgcc_s.so.1`, `'GOMP_[0-9][0-9.]*'` on `libgomp.so.1` and `'OPENSSL_[0-9][0-9.]*'` on `libssl.so.3`. The newest version printed must be the floor or newer.

### On Windows

The **Microsoft Visual C++ Redistributable** for your CPU. Setup refuses `clef-platform` without it. In PowerShell, each of these should print `True` (arm64 doesn't need the third):

```powershell
Test-Path "$env:SystemRoot\System32\MSVCP140.dll"
Test-Path "$env:SystemRoot\System32\VCRUNTIME140.dll"
Test-Path "$env:SystemRoot\System32\VCRUNTIME140_1.dll"
```

The Vulkan build also uses `vulkan-1.dll` from the same folder, which a GPU driver installs; without it setup picks CPU.

### On macOS

macOS 13.3 or later, the builds' floor. [macOS](#macos) says what differs there.

## Turn it on

In PowerShell, write the path in the commands below as `"$HOME/.pact/tools/clef.mjs"`.

1. **Get the pact.** Clef installs with it, and the install also changes every Claude Code session on your machine, so read [Install the pact](install.md) from the top first. If you have no clone yet, [clone it](install.md#2-clone-the-repo).
2. **Put `clef` on your tools list.** If you have no `~/.pact/config.json`, first copy `config.json` and `blocks/` from the clone's [`builder/default-config/`](../builder/default-config/) into `~/.pact/`. Your file replaces the pact's default configuration whole, and this copy keeps the default rules. Then add `"tools": ["clef"]` to `~/.pact/config.json`, beside any tool already listed. In Scriptorium, picking a Clef model under **Install a decision-one model** lists `clef` too.
3. **Apply the install:** read [the dry run](install.md#4-run-the-dry-run-and-read-it), then run [the apply command it prints](install.md#5-install-with---apply). `~/.pact/tools/clef.mjs` appears.
4. **Set it up.** The first command prints the plan and fetches nothing; check the platform and reason it names. The second downloads about 6.7 GB.

   ```sh
   node ~/.pact/tools/clef.mjs setup
   node ~/.pact/tools/clef.mjs setup --yes
   ```

5. **Start it**, and repeat until the line it prints holds `"state":"ready"`:

   ```sh
   node ~/.pact/tools/clef.mjs ensure --wait 60
   ```

   If the line says `not-set-up`, run step 4 again. If it says `failed`, run `clef status`; `clef stop` clears the failure, so the next `ensure` tries again. If the server stopped while loading, see [How a caller uses it](#how-a-caller-uses-it).

[How a caller uses it](#how-a-caller-uses-it) shows what to send it.

## What it fetches

Only `clef setup --yes` fetches anything, and only these, each checked by size and sha256 before it is kept:

- **A llama.cpp server build** (tag `b12211`, MIT license) from `github.com/ggml-org/llama.cpp`, 12 to 38 MB, one archive for your platform. The license files the pin table names are kept beside it: llama.cpp's `LICENSE` on Linux and macOS, and on Windows only `LICENSE-LLVM-OpenMP`, since the Windows archive holds no llama.cpp `LICENSE`. That license is the repository's own file at the pinned tag, [`LICENSE` at b12211](https://github.com/ggml-org/llama.cpp/blob/b12211/LICENSE) (MIT; byte for byte the file the Linux archive carries, sha256 `94f29bbe…`).
- **One model**, the variant you pick, at one pinned commit, Apache-2.0 per its model card:

| Variant | File | From | Size | Free disk to plan for |
| --- | --- | --- | --- | --- |
| `flash` (default) | `Clef-Flash-Q4_K_M.gguf` | `huggingface.co/ggml-org/Clef-Flash-GGUF` | 6.7 GB | about **7.6 GB** |
| `full` | `Clef-Q4_K_M.gguf` (the 27B) | `huggingface.co/ggml-org/Clef-GGUF` | 19.5 GB | about **22 GB** |

The free disk is on the drive that holds your Claude home folder: setup refuses when the model, the archive, the unpacked files and a 10% margin do not fit. Downloads go over `https:` only, and only to these hosts: `github.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com`, `huggingface.co` and `us.aws.cdn.hf.co`. A redirect anywhere else is refused (`clef-redirect`). Everything lands in the clef folder, `<Claude home>/pact-clef/`, which no install writes or deletes.

- **No proxy.** Setup connects directly. It sends no cookie or token, and reads no address from the environment.
- **A broken model download** goes on from the bytes it has when you run `setup --yes` again, and the whole file is then hashed. The server archive starts again from nothing.

## Example machines

Each is one machine, not a promise for yours.

### A Windows x64 machine with a GPU

The owner's machine: Vulkan, a discrete GPU with 32 GB, `flash` (Q4_K_M), `-c 65536 -ub 8192 -b 8192`. The server's peak working set was about **7.0 GiB** of RAM, and the GPU's memory use rose by about **7.8 GiB** at load and **7.9 GiB** after a 4,766-token prompt. That is about 1.1 GiB more GPU memory than the earlier `-c 16384 -ub 4096 -b 4096`, measured the same way. A warm answer to a 4,766-token state took 527 to 645 ms. With the earlier arguments and a small state, a cold start (nothing running to ready) took about 5 seconds with the model in the file cache, and a warm answer through the supervisor took a median of 41 ms (95th percentile 54 ms).

**`full` is unmeasured:** its memory use with the current arguments, its load time and its answer time have not been measured on any platform.

### One-off runs on CPU

Before these platforms were added, the pinned server and the `flash` model ran six test cases on each machine below. The arguments were those of that time, `-c 16384 -ub 4096 -b 4096`, plus `-nr` except on the Intel Mac. They are now `-c 65536 -ub 8192 -b 8192`, and this page has no CPU figures for those. Ready is the time from the server's start. These are one-off runs, not a promise for yours.

| Machine | CPU | CPUs, RAM | Ready | Median answer | Server's peak memory |
| --- | --- | --- | --- | --- | --- |
| Windows x64 | AMD EPYC 7763 | 4, 16 GB | 3 s | 17 s | 5.1 GiB |
| Linux x64 | Intel Xeon 6975P-C | 4, 15 GB | 2 s | 8 s | 6.7 GiB |
| Linux arm64 | Neoverse N2 | 4, 16 GB | 2 s | 19 s | 6.7 GiB |
| Windows arm64 | Cobalt 100 | 4, 16 GB | 4 s | 16 s | 5.1 GiB |
| macOS x64 (Intel) | Intel i7-8700B | 4, 14 GB | 113 s | not recorded; each took 34 to 70 s, with verbose logging | not recorded |

## Commands

| Command | What it does |
| --- | --- |
| `setup [--variant flash\|full] [--cpu]` | Prints the plan: the platform it picked and why, the variant and its model's size, each file to fetch with its host and size, the free space. Fetches nothing and writes only the clef folder. |
| `setup [--variant flash\|full] [--cpu] --yes` | Fetches, checks, unpacks and keeps the files, then records `setup.json`, the variant included. |
| `verify` | Re-hashes the server files and the recorded variant's model against the pin table, one line each; exits non-zero on a mismatch. |
| `ensure [--wait n]` | Starts the supervisor if none runs and prints one JSON line (below). |
| `status` | Prints the platform, tag, backend, model (`model:`, the start of its sha256), variant (`variant: flash` or `variant: full`), run state and the last failure word. Never a token, key or path outside the clef folder. |
| `stop` | Ends the supervisor and its server, and clears a recorded failure. |
| `remove [--yes]` | Without `--yes`, names what it would delete and its size. With it, stops a live supervisor and deletes the clef folder. |

A refusal is two lines, `REFUSED <word>: <reason>` and then a `NEXT:` line saying what to do instead. Every mode but `ensure` ends with `RESULT: pass`, `RESULT: fail ...` or `RESULT: refused <word>` (exit 0, 1 or 2); `ensure` prints its JSON line and exits as its table says.

**Changing the variant.** Run `clef stop`, then `clef setup --variant <variant> --yes`; setup refuses `clef-running` while a supervisor lives. `flash` is the default, so a `setup` with no `--variant` selects `flash`, whatever was set up before. A downloaded model stays on disk when you switch, and switching back hashes it instead of downloading it again; both together take about 26 GB. `remove --yes` deletes them. A `setup.json` written before variants existed reads as `flash`.

**Backend and speed.** The [platform table](#platforms) says what setup picks; `--cpu` forces CPU. In the [one-off runs](#one-off-runs-on-cpu) a CPU answer took 8 to 23 s on Linux and Windows and 34 to 70 s on the Intel Mac, and it **can take up to 3 minutes** on a slow machine; the text in its `state` can make it slow. The supervisor answers `no-answer` after 180 s with nothing from the server on CPU, and 60 s on a GPU. Give a caller's own timeout the same room. The [coverage hint](coverage.md) gives up after 60 s, so on a CPU it can end `unavailable (timeout)`.

## How a caller uses it

This interface is V1's. It changes only through a spec change, which adds a `v` field to `run.json`.

**`ensure`** prints `{"url":"http://127.0.0.1:<port>","state":"<state>"}`. The `url` is there once a supervisor has written `run.json`; `starting` has none on the first call that starts the supervisor (always so with `--wait 0`), and `not-set-up` and `failed` carry `reason` and no `url`. Read `port` from `run.json` when you need it before `ready`.

| State | Means | Exit |
| --- | --- | --- |
| `ready` | the server answers | 0 |
| `starting` | a supervisor runs; the server is not ready yet | 0 |
| `not-set-up` | no setup, a file is missing, or the pin changed (`reason`: `missing` or `pin-changed`); it never fetches | 3 |
| `failed` | the last start failed less than 10 minutes ago; `reason` is `exit` or `timeout`; it starts nothing | 4 |

`--wait n` (0 to 60 seconds, default 0) waits for `ready`. A start that fails is recorded in `run.fail`; `stop` clears it.

**A `stop` during a start** waits up to 10 seconds for the supervisor to write `run.json`, then ends it. If it still can't, or a `setup --yes` is running, it stops nothing, leaves every file alone, says `a start or a setup is under way; nothing was stopped` and exits 1, and `remove --yes` then deletes nothing. If neither is running, `run.lock` is left from a run that was killed, and its pid now belongs to another program: delete that file from the clef folder and run it again.

**A server that ends while loading** the model gets one more line, on `ensure`'s stderr and in `status`: `the server stopped while loading the model on <platform key> (<code>); this build may not support this CPU or system. See docs/clef.md`. On a GPU build it adds ``; try `clef setup --cpu` ``. `<code>` is the server's exit code or signal name, and `unknown` on the [keeper](#when-the-supervisor-dies). `run.fail` records the stage, `load` or `serve`, that code and the platform key. The line shows only while the recorded platform key is the set-up one, and `status` drops it once a server is ready. Check [what your machine needs](#what-your-machine-needs) first.

**`run.json`**, in the clef folder, holds `port`, `run`, `pid`, `serverPid` and `started`. Any program on the machine may call the supervisor: it takes no token.

**Two routes**, on `127.0.0.1:<port>` only. Every request needs `Host: 127.0.0.1:<port>` and no `Origin` header, so a web page can't reach it:

- `GET /health` returns `{"run","pid","serverPid","ready"}`.
- `POST /v1/systemone` with `content-type: application/json` and a body under 256 KB: `{"state": <any JSON>, "questions": {"<id>": {"type": "noul" | "score" | "choice", "instructions": "...", "criteria": {"<key>": "<text>"}}}}`. `criteria` names a `choice` question's keys. On a `noul` question it may say what `true` and `false` mean, and the model reads it.

**The answer** is built by the supervisor from checked values, never passed through from the server: `{"<id>": {"noul": n}}`, `{"<id>": {"score": n}}` or `{"<id>": {"choice": "<key>", "probabilities": {"<key>": n}}}`, with each `n` a finite number from 0 to 1 and each `choice` one of the keys you sent. Anything else, and every server error, is `502 {"error":"no-answer"}`. A caller should check the answer the same way and use only numbers and keys it sent. A refused request is a fixed 4xx with a reason word, never an echo of the request: more than 64 questions is `400 {"error":"body"}`. Before the server is ready, or while the supervisor stops, a valid request gets `503` (`not-ready` or `stopping`).

**Nothing starts at login or boot.** Clef is no service: only `ensure` starts it. `setup.json` records `node`, the absolute path of the Node that ran setup, so a caller can start `clef.mjs` with the same one.

The supervisor stops itself after 30 minutes with no forwarded request, when the server exits, and when its own script is gone or changed (a `clef` taken off the tools list, or an install that changed the tool).

## Things to know

- **Pin age.** A pin is made only when each pinned file is at least 14 days old. A release asset's age counts from the later of its `created_at` and `updated_at`; the model's counts from the Hugging Face Hub's own record of that file's last change (the tree API's `lastCommit` date at the pinned commit), which a commit pushed with git can set to any date ([ADR 0166](adr/0166-a-pinned-download-is-at-least-14-days-old.md) says what a pin PR checks). Review holds the rule; the tool does not check it when it runs.
- **A pin bump.** After an install that changes the pin table, `ensure` reports `not-set-up` with `pin-changed` (and `status` shows the old tag) until you run `clef stop` and then `clef setup --yes` (add `--variant full` if you use full Clef). Setup refuses `clef-running` while a supervisor lives.
- **`CLAUDE_CONFIG_DIR`.** A value you set is accepted only as an absolute path, and the tool refuses it (`clef-home`) when the command starts from a folder that contains that Claude home folder, because a cloned project's settings can set that variable. Start from beside your Claude home folder, or from a subfolder of it other than `pact-clef/`, instead.
- **Prompt size.** The server takes a prompt of up to 8,192 tokens, its batch size, counting the state, the questions and the model's own template. As a rough guide, 18,702 characters of English state came to 4,766 tokens, so keep a state under about 30,000 characters. A longer prompt gets `502 {"error":"no-answer"}`, and a body over 256 KB gets `413` first.
- **Your environment doesn't reach the server.** Its arguments are fixed, and it gets a short named list of variables and a fixed `PATH`. No `GGML_*`, `LLAMA_*`, `HF_*`, `VK_*` or `NODE_*` variable passes, so none can tune it or pick a device.
- **Logs.** `serve.log` in the clef folder holds counts, timings and reason words only, capped at 1 MB.

## When the supervisor dies

The server should not outlive its supervisor. What ends it depends on the platform:

| Platform | What ends the server |
| --- | --- |
| Windows | A job object: the server ends with the supervisor |
| Linux with `/usr/bin/setpriv` | The server starts through it, so the kernel ends the server |
| Linux without it, and macOS | The keeper |

- **The keeper.** The supervisor starts a small keeper (`clef keep`, the same script, reached over a channel only the supervisor holds), and the keeper starts the server. When the supervisor dies, the channel closes and the keeper ends the server. `clef keep` run by hand refuses `clef-keep`.
- **The record.** If the supervisor and the keeper are both killed, the server can outlive them. On the keeper, `run.server` records its pid and port. The next `ensure`, `stop`, `setup --yes` or `remove --yes` ends it, but only once it refuses a request with no key and with a wrong key and then takes the run's key. A record from before the last boot, or one whose port answers otherwise, is removed and nothing is ended.
- **Linux's second check.** On Linux, the next `ensure`, `stop`, `setup --yes` or `remove --yes` also ends any server left running from the clef folder's `runtime/`, so one that outlives both a supervisor and a keeper killed with `SIGKILL` runs only until then. One exception: on the keeper, `setup` refuses `clef-orphan` while a recorded server is still loading (without `--yes`, while it runs at all), and `clef stop` ends it.
- **An orphan still loading, on macOS.** While a recorded server is still loading, `ensure` says `starting` and starts nothing. `stop` prints `orphan still loading (pid <n>); run stop again` and exits 1. `remove --yes` exits 1 and deletes nothing, setup refuses `clef-orphan`, and `status` prints the pid. Run `clef stop` again once it has loaded. A server that never loads stays until you end that pid yourself or reboot; check first with `ps -p <pid>` that the pid is a `llama-server`, since a pid can be reused.
- **What isn't covered, on macOS.** A server started in the moment before `run.server` is written, whose supervisor and keeper are then both killed, is not recorded. Find it with `ps` and end it yourself.

## macOS

- **What it needs.** A Mac on macOS 13.3 or later, with Node 24. On Apple Silicon with an arm64 node, setup picks Metal, and `--cpu` picks CPU. On an Intel Mac, and with an x64 node on Apple Silicon, it picks the Intel CPU build. Expect 16 GB of memory to be the floor; on Apple Silicon that was set under the earlier `-c 16384 -ub 4096 -b 4096`, and the current arguments are unmeasured on a Mac.
- **Quarantine.** The tool's own downloads carry no quarantine mark. If macOS still blocks `llama-server` at start ("cannot be opened" or "not verified"), run `clef verify` first. Once it passes, run `xattr -dr com.apple.quarantine <clef folder>/runtime`.
- **The files.** `run.key` is mode 0600.
- **Two more controls.** On macOS the caller's `TMPDIR` passes to the server, beside the named environment. A pin PR checks each Mach-O file in the build: thin, built for the row's CPU, no flags, its `minos` printed. The threat model lists both.

## Changing the pins

For a maintainer. The weekly [`clef-pins`](../.github/workflows/clef-pins.yml) run lists a newer llama.cpp release in its summary. The pin table is in [`pact/tools/clef.mjs`](../pact/tools/clef.mjs). In the tool, a pin pull request changes only that table and its file lists. It also updates the pinned names in [`clef.test.mjs`](../gates/tests/clef.test.mjs) and the versions on this page, and the security pair reads it ([ADR 0166](adr/0166-a-pinned-download-is-at-least-14-days-old.md) says what its record cites and how old a file must be).

1. **Write the pin** by hand. For the server, set `SERVER.tag`, then each platform's `asset`, `size`, `sha256` and `kind`. For a model, set `commit`, `file`, `size` and `sha256`, and skip to step 4.

   Check each server `sha256` against the digest GitHub publishes for that release asset. A mismatch stops the pin and goes to the owner:

   ```sh
   gh api repos/ggml-org/llama.cpp/releases/tags/<tag> --jq '.assets[] | [.name, .digest] | @tsv'
   ```

   Each `asset` in the table must be listed, and its digest must be `sha256:` followed by the row's `sha256`. That digest covers the whole archive. The per-file rows come from step 2.
2. **Print the file list.** Run this from the repo root, with a scratch folder outside the repo:

   ```sh
   node gates/tests/clef-files-list.mjs <scratch folder> [platform key ...]
   ```

   It downloads the pinned archive through the tool's own fetch, runs nothing from it, and prints the program's name (the row's `exe`), the `files` rows to paste and a library report. CI never runs it.
3. **Read the report. Any flag stops the pin** and goes to the owner: a longer list of allowed libraries is a decision, not a fix.
   - **macOS:** a library outside `@rpath/`, `@loader_path/`, `@executable_path/`, `/usr/lib/` and `/System/`; a search path that leaves the kept folder; an `@rpath/` name no kept file provides; a file that isn't built for the row's CPU alone. It also prints each file's `minos`, which sets the macOS version this page asks for. [`clef-macho.test.mjs`](../gates/tests/clef-macho.test.mjs) holds the bad cases.
   - **Linux and Windows:** a library no kept file provides and the allowed list doesn't name, a file built for another CPU, and an ARM64EC image. On Linux it prints the glibc floor, which goes in the row's `glibc`, and the versions the [table above](#on-linux) gives. [`clef-binary.test.mjs`](../gates/tests/clef-binary.test.mjs) holds the bad cases.
4. **Run the six cases** before the pull request merges. Set up the new pin from the branch's own `clef.mjs` on a real machine, and send the cases in [`clef-cases.json`](clef-cases.json) through the supervisor. Each must land in the same band as its `baseline`, or give the same top pick. Record each gap, a warm answer's time (the budget is 100 ms on the owner's GPU machine) and the peak memory. No script or CI job does this.

The record also names the release page, says whether the release is marked immutable, and says it came from the `ggml-org` account.

- **The sources are fixed.** A pin may name only `ggml-org/llama.cpp`, `ggml-org/Clef-Flash-GGUF` and `ggml-org/Clef-GGUF`. Moving one changes the tool and the gate test's own constants ([`clef.test.mjs`](../gates/tests/clef.test.mjs), "the shipped pin table passes the shape check, and fixes both repos").
- **Two platforms may share an archive** only when their rows are equal field for field.
- **Keep `-nr` on CPU builds.** It turns off weight repacking. Without it, build b12211 aborts while loading Clef-Flash on CPUs where it would repack: an Intel Xeon with AMX, Linux arm64 and Windows arm64 all failed. On the one CPU measured both ways it cost nothing measurable and cut peak memory from 7.6 to 5.1 GiB. Check this again before a new build drops it.

## Turning it off and removing it

First free the disk: run `clef stop`, then `clef remove --yes` (a session running it takes a checkpoint, since the downloads cannot be restored from git). Then take `clef` off the `tools` list and apply the install; that removes the script, and a supervisor still running sees its script gone and stops within a minute. To roll the pact back past the commit that added `clef`, take it off the list and apply first; see [install.md](install.md#roll-back-to-an-older-version).
