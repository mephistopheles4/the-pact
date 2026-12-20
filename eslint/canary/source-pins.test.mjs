// The canary's pins file: the one file that may read shipped code as text. Never imported or run.
const src = readFileSync(join(REPO, 'pact', 'tools', 'clef.mjs'), 'utf8');
