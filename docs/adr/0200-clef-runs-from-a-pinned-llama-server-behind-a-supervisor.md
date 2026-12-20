# Clef runs from a pinned llama-server behind a supervisor

PACT-61, PACT-82 and PACT-91. This gathers the reasons and the rejected options of three specs the repo no longer holds (PACT-269). How `clef` works today is in [clef.md](../clef.md), and the pins' age rule is in [ADR 0166](0166-a-pinned-download-is-at-least-14-days-old.md).

## Decision

- **A pinned `llama-server`, with no Ollama.** Ollama is an install of over 1 GB with a background service, and a change of its format had already broken one Clef pull. `llama-server` gave the same answers on [six cases](../clef-cases.json), with a largest gap of 0.0024.
- **The install copies one script, and setup fetches the rest.** An install that pulled 6.7 GB unasked was rejected.
- **A supervisor stands in front of the server.** Callers never reach `llama-server` itself, so the idle timer, the routes and the answer check each have one home.
- **Files are hashed at setup and by `verify`, not at each start.** Files at rest are the machine's own, and hashing 6.7 GB at each start is slow.
- **The Q4_K_M model file (6.7 GB), not Q8_0 (9.7 GB).** It is smaller and faster, and the six cases measure whether its answers match.
- **The tool reads zip and tar itself.** It starts no `tar` or `unzip`.
- **A weekly lookup reports a stale pin and updates nothing** (PACT-314). `.github/workflows/clef-pins.yml` runs Renovate in lookup mode with no token. A model or the Renovate image that has moved turns the run red until a pin PR merges. The server is report only: llama.cpp ships builds daily, and Renovate looks up its releases only with a token, so it reads the tags, which carry no date. ADR 0166's age check stays at the pin PR's review.
- **The rules say "a decision model", not "Clef".** Another model can then take its place with its own pin table and runner. A new runner, model source or runtime still changes the threat model's class "What you install and CI run".

### Ending the server

- **The keeper, where nothing else ends the server.** macOS has no signal for a dead parent. The keeper ends the server when its channel to the supervisor closes, and the kernel closes that channel. Rejected: `/bin/ps`, and `kqueue` through a native add-on, since each is one more program to start or trust.
- **On Linux, `setpriv` where it exists, else the keeper.** `setpriv` still works when the supervisor and the keeper are both killed. NixOS and slim Debian have no `/usr/bin/setpriv`, so refusing without it was rejected, and so was the keeper everywhere.
- **A keyed probe before ending a leftover server.** The server must refuse a request with no key and one with a wrong key, then take the run's key. Matching process paths with `ps` was rejected, since that proves only a path.
- **A leftover server that is still loading is waited for, never killed.** Its `503` doesn't prove whose server it is.

### More platforms

- **`-nr`, which turns off weight repacking, on every CPU build and never on a GPU build.** Which CPUs crash without it can't be known ahead, and no evidence covers GPUs.
- **No CI job serves the model.** The owner: "no jobs at all.... we already run a ci job, why do we need another???" The cost is that a fault only a loaded model shows is found on a user's machine.
- **No form for field reports.** The owner: "a field report gives nothing to act on".
- **Libraries are reported when a pin is made.** Setup checks only glibc and the Windows runtime. Library search paths vary by distribution, so a wider check would guess.
- **No arm64 Vulkan build** until a machine can run the six cases on it, since an unchecked backend's answers would reach users at once.

## Left out

- **Builds:** CUDA, ROCm, SYCL, OpenVINO and OpenCL (hundreds of MB each, no machine to run them on, and Vulkan covers NVIDIA, AMD and Intel), musl, s390x, Android and Snapdragon.
- **Features:** the image file, automatic pin updates (detection is in: PACT-314), a hook that calls Clef on every tool call, and one server shared between users.
- **Known gaps, not built:** the keeper runs any command its channel names. `run.server` is written after the server starts. The Mach-O check doesn't flag `LC_LOAD_UPWARD_DYLIB`, `LC_DYLD_ENVIRONMENT`, a `..` after an allowed prefix, or a `/System/` path outside `/System/Library/`.
