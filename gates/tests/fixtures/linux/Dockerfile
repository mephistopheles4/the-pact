# The Linux run of the gate's tests and the install harness (#96).
#
# Node 24, the lowest line the install accepts (from 24.15), on Linux, with no
# PowerShell: the suite never needs it (#210), and run.sh refuses to run if
# one is found.
# Node sits in /usr/local/bin, never /usr/bin or /bin: the harness hides Node by
# leaving its folder off PATH, so it must not share a folder with git.
# The tests run as a user that is not root, so the unreadable-file cases can be
# planted. The checkout is never mounted: run.sh clones a git bundle of one
# commit, so the run tests that commit, on a case-sensitive file system.
#
# Build, from the repo root, with <ctx> an empty folder outside the repo (pulls
# the Node image and git, a network fetch). The image needs pact/deps's manifest
# and lockfile too, so the two archives put both in <ctx>:
#   git archive HEAD:gates/tests/fixtures/linux | tar -x -C <ctx>
#   git archive HEAD pact/deps/package.json pact/deps/package-lock.json | tar -x -C <ctx>
#   docker build -t pact-linux:96 <ctx>
# Run, from the repo root, with the commit to test:
#   git bundle create <tmp>/pact.bundle HEAD
#   docker run --rm --network none -v <tmp>:/in:ro -v <out>:/out pact-linux:96
# <out> is an empty folder outside the repo; the run writes its record there
# (record.txt, the output as printed), to post on the issue.
#
# athanor runs this image too (#361), by the repo's athanor.json: it replaces
# the CMD with its own command and tests the working tree as one synthetic
# commit, so only the bundle run above tests a real commit, and only it
# writes a record.
#
# Pinned by digest: Node 24 on Debian 12 (bookworm), node v24.21.0 as checked
# on 2026-10-10 (#210). git is not pinned, since Debian drops old package
# versions, so a rebuild may get a newer git; the run prints the version it used.
FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates libsecret-tools gnome-keyring dbus \
 && rm -rf /var/lib/apt/lists/*

COPY run.sh /usr/local/bin/pact-linux-run

RUN useradd --create-home --shell /bin/bash runner
USER runner
# A real Claude folder with a plain subfolder, so the real-home project cases
# are planted rather than skipped. They are dry-run refusals and write nothing.
RUN mkdir -p /home/runner/.claude/agents \
 && git config --global user.name runner \
 && git config --global user.email runner@localhost \
 && git config --global init.defaultBranch main
# The pact's packages (PACT-290): npm ci from pact/deps's manifest and lockfile
# warms npm's cache in the image, so a run, offline, installs them with
# with-deps.sh. athanor.json names both files as inputs, so a change to either
# rebuilds the image.
COPY --chown=runner pact/deps/package.json pact/deps/package-lock.json /tmp/pact-deps/
RUN cd /tmp/pact-deps \
 && npm ci --ignore-scripts --no-bin-links --no-audit --no-fund --loglevel=error \
 && rm -rf /tmp/pact-deps
COPY with-deps.sh /usr/local/bin/pact-with-deps
WORKDIR /home/runner
CMD ["bash", "/usr/local/bin/pact-linux-run"]
