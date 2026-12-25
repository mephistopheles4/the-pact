// The canary's pins file: the one file that may read shipped code as text. Never imported or run.
assert.match(readFileSync(join(REPO, 'pact', 'tools', 'clef.mts'), 'utf8'), /loopback/);
