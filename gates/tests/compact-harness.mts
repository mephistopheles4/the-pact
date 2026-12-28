// Helpers for the auto-compact install tests (#482): a configuration file, the
// live settings, the pact's group as the install writes it, and the files an
// install leaves. They install nothing themselves.
import { mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installNode } from '../install-hooks.mts';
import { isFile } from '../install-io.mts';
import { nodeEnv } from './install-harness.mts';

export const EVENTS = ['PostToolBatch', 'UserPromptSubmit', 'Stop', 'PreCompact', 'SessionStart'];

/** Writes .pact/config.json in the home folder `h`: schema 1 and `doc`. */
export function config(h, doc) {
  mkdirSync(join(h, '.pact'), { recursive: true });
  writeFileSync(join(h, '.pact', 'config.json'), `${JSON.stringify({ schema: 1, ...doc })}\n`);
}
// The usage hook is off here, so these tests see the window's hooks alone; C1, with no configuration, sees both.
export const windowCfg = n => ({ settings: { 'auto-compact-window': n, 'usage-pause': false } });
export const live = h => JSON.parse(readFileSync(join(h, '.claude', 'settings.json'), 'utf8'));
export const writeLive = (h, doc) => writeFileSync(join(h, '.claude', 'settings.json'), JSON.stringify(doc, null, 2), { mode: 0o600 });
export const script = h => join(h, '.pact', 'hooks', 'compact-handoff.mjs');
export const usageScript = h => join(h, '.pact', 'hooks', 'usage-pause.mjs');
export const runScript = h => join(h, '.pact', 'hooks', 'run.mjs');
/** The Node the install names in the entries here, on the PATH the install tests give it. */
export const hookNode = () => installNode({ path: nodeEnv().PATH, execPath: process.execPath, version: process.version, platform: process.platform, realpath: realpathSync, isFile }).stable;
const onUsageEvent = event => event === 'PostToolBatch' || event === 'UserPromptSubmit';

/** The group the install writes for `event` with window `w` (0: off) and the usage hook's `lines` ([weekly, session], or null: off); null when neither hook takes the event. */
export function pactGroup(h, w, event, lines = null) {
  const args = [...(w > 0 ? ['--handoff', String(w)] : []), ...(lines !== null && onUsageEvent(event) ? ['--weekly', lines[0], '--session', lines[1]] : [])];
  if (!args.length) return null;
  const group = { hooks: [{ type: 'command', command: hookNode(), args: [runScript(h), ...args], timeout: 15 }] };
  return event === 'SessionStart' ? { matcher: 'compact', ...group } : group;
}

/** The two groups an install from before PACT-361 wrote for `event`: the hand-off hook's with window `w`, and the usage hook's with the default lines. */
export function oldGroups(h, w, event) {
  const group = args => ({ hooks: [{ type: 'command', command: 'node', args, timeout: 15 }] });
  const handoff = group([script(h), String(w)]);
  return [event === 'SessionStart' ? { matcher: 'compact', ...handoff } : handoff, ...(onUsageEvent(event) ? [group([usageScript(h), 'hook', '--weekly', '75', '--session', 'off'])] : [])];
}

/** Every file under `dir` (not folders), relative, but not the install record, the backups or the builder kit (whose copy of the overlay is the payload's own). */
export function files(dir) {
  return readdirSync(dir, { recursive: true })
    .map(String)
    .map(p => p.replace(/\\/g, '/'))
    .filter(p => statSync(join(dir, p)).isFile() && p !== '.pact/install.json' && !p.startsWith('.pact/backups/') && !p.startsWith('.pact/builder/'))
    .sort();
}

/** The rules file without the notice's two lines: its digest and its "Values set". */
export const withoutNotice = text => text.split('\n').filter(l => !l.startsWith('**Configuration in effect.**') && !l.startsWith('Values set:')).join('\n');
