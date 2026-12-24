#!/bin/bash
# Installs the packages the gate's tests need, the pact's (pact/deps) and the
# table-of-contents script's (docs/toc), from the image's npm cache, offline,
# then runs the command it is given (PACT-290, PACT-457). The image warmed that
# cache from its own copies of the two lockfiles (deps/ and toc-deps/ beside the
# Dockerfile), and a gate test holds each copy equal to its source, so a
# lockfile change rebuilds the image. No script runs and no bin is linked.
set -u
for dir in pact/deps docs/toc; do
  env -u NODE_OPTIONS npm ci --offline --prefix "$dir" --ignore-scripts --no-bin-links --no-audit --no-fund --loglevel=error || {
    echo "refused: npm could not install $dir from the image's cache"
    echo "NEXT: rebuild the image (athanor rebuilds it when gates/tests/fixtures/linux changes); check that deps/ there matches pact/deps, and toc-deps/ matches docs/toc."
    exit 2
  }
done
exec "$@"
