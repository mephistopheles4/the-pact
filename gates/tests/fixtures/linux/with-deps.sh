#!/bin/bash
# Installs the pact's packages (pact/deps) from the image's npm cache, offline,
# then runs the command it is given (PACT-290). The image warmed that cache
# from its own copy of pact/deps's lockfile (deps/ beside the Dockerfile), and a
# gate test holds the copy equal to pact/deps, so a lockfile change rebuilds the
# image. No script runs and no bin is linked.
set -u
env -u NODE_OPTIONS npm ci --offline --prefix pact/deps --ignore-scripts --no-bin-links --no-audit --no-fund --loglevel=error || {
  echo "refused: npm could not install pact/deps from the image's cache"
  echo "NEXT: rebuild the image (athanor rebuilds it when gates/tests/fixtures/linux changes); check that deps/ there matches pact/deps."
  exit 2
}
exec "$@"
