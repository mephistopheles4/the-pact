// Test helpers that read the repo's payload (#151): the pact's rules file,
// AGENTS.md, its agents, and the settings overlay. A test that imports this file reads every agent file, so the runner
// picks it for any change to one. The agent list is read on first use, never
// at import.
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { plainFile } from '../plain-copy.mts';
import { REPO } from './text.mts';
import { read, tempDir, writeTree } from './tree.mts';

/** Today's payload, copied from the repo, its scripts as the install's plain copy holds them (PACT-210). */
export function realPayload(root) {
  cpSync(join(REPO, 'pact'), join(root, 'pact'), { recursive: true });
  for (const dir of ['pact', 'pact/tools', 'pact/hooks', 'pact/guard']) {
    for (const f of readdirSync(join(root, dir)).filter(f => /\.m[jt]s$/.test(f))) {
      const from = `${dir}/${f}`;
      const { rel, bytes } = plainFile(from, readFileSync(join(root, from)));
      rmSync(join(root, from));
      writeFileSync(join(root, rel), bytes);
    }
  }
  cpSync(join(REPO, 'AGENTS.md'), join(root, 'AGENTS.md'));
}

/** Today's settings overlay, as the repo holds it. */
export function realOverlay() {
  return readFileSync(join(REPO, 'pact', 'settings.overlay.json'), 'utf8');
}

/** A pact hook script (#482, PACT-152), as the repo holds it: compact-handoff unless another name is given. */
export function realHook(name = 'compact-handoff') {
  return readFileSync(join(REPO, 'pact', 'hooks', `${name}.mts`), 'utf8');
}

/** The pact's own agent files, as { 'pact/agents/<file>': text }. */
export function realAgents() {
  const out: Record<string, string> = {};
  for (const f of readdirSync(join(REPO, 'pact', 'agents')).sort()) {
    if (f.endsWith('.md')) out[`pact/agents/${f}`] = read(join(REPO, 'pact', 'agents', f));
  }
  return out;
}

/** The pact's own workflow playbooks, as { 'pact/workflows/<file>': text }. */
export function realWorkflows() {
  const out: Record<string, string> = {};
  for (const f of readdirSync(join(REPO, 'pact', 'workflows')).sort()) {
    if (f.endsWith('.md')) out[`pact/workflows/${f}`] = read(join(REPO, 'pact', 'workflows', f));
  }
  return out;
}

/**
 * A stage built on the pact's real text (rules.md, the review and posting files, AGENTS.md,
 * every agent and shipped workflow playbooks), today's overlay, and the given files.
 */
export function stage(t, files = {}) {
  const root = tempDir(t);
  writeTree(root, {
    'pact/rules.md': read(join(REPO, 'pact', 'rules.md')),
    'pact/review.md': read(join(REPO, 'pact', 'review.md')),
    'pact/posting.md': read(join(REPO, 'pact', 'posting.md')),
    'AGENTS.md': read(join(REPO, 'AGENTS.md')),
    ...realAgents(),
    ...realWorkflows(),
    'pact/settings.overlay.json': realOverlay(),
    ...files,
  });
  return root;
}
