#!/bin/bash
# Installs the pact's packages (pact/deps) from the image's npm cache, offline,
# then runs the command it is given (PACT-290). The image warmed that cache
# from pact/deps's lockfile, which athanor.json names as an input of the image,
# so a lockfile change rebuilds it. No script runs and no bin is linked.
set -u
env -u NODE_OPTIONS npm ci --offline --prefix pact/deps --ignore-scripts --no-bin-links --no-audit --no-fund --loglevel=error || {
  echo "refused: npm could not install pact/deps from the image's cache"
  echo "NEXT: rebuild the image from this commit's pact/deps, as gates/tests/fixtures/linux/Dockerfile says; athanor does so itself when athanor.json's inputs name both files there."
  exit 2
}
exec "$@"
