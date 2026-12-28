// The one list of the files an apply changes (PACT-470), made at the end of
// the plan: the backup, the dry run's count of it, the final check and the
// closing line each read it, and none of them names a file.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { ANTIGRAVITY_CONFIG_REL, CODEX_CONFIG_REL, PACT_ID, RECORD_REL, formatPlain } from './install-core.mts';
import { CODEX_IDENTITY_RULES_REL, codexConfigHolds } from './install-codex.mts';
import { guardDrift } from './install-guard.mts';
import { AG_CLI_SETTINGS } from './install-hooks.mts';
import { GH_APP_AUTH_DATA_REL, IDENTITY_GITCONFIG_PLACEHOLDER, IDENTITY_RECORD_REL, ghAppAuthConfigRel, ghAppAuthSetupRel } from './install-identity-core.mts';
import { readSettings } from './install-json.mts';
import { entryDrift, guardHolds } from './install-settings.mts';

/**
 * How the final check looks at a listed file. `entries` is for a file shared
 * with the owner: `holds` reads the pact's own entries and nothing else, from
 * the file's text, or null when it is gone.
 */
export type Look =
  | { kind: 'bytes', sha256: string }
  | { kind: 'deleted' }
  | { kind: 'link', target: string }
  | { kind: 'unlinked' }
  | { kind: 'packages', tree: string }
  | { kind: 'record' }
  | { kind: 'entries', ok: string, bad: string, holds: (text: string | null) => boolean };

/**
 * One path the pact holds or changes. `writes`: this apply writes or deletes
 * it. `was`: what the plan found there; `folder` is one the backup never takes
 * whole, a copied skill folder whose files have entries of their own, or the
 * packages, which npm makes again. `leftOut`: only the identity step writes it,
 * and the backup can't copy it, since it is reached through a link or is not a file.
 */
export type Listed = { path: string, harness: string, writes: boolean, was: 'file' | 'absent' | 'link' | 'folder', sha256: string | null, target?: string, looks: Look[], leftOut: boolean };

const holdsSettings = (fn: (now: Map<string, any>) => boolean) => (text: string | null) => {
  const now = text === null ? null : readSettings(text);
  return now !== null && fn(now);
};

/** Each file the agent-identity step (gates/install-identity.mts) may write for one provider, with its harness. */
export function identityStepFiles(provider: string): { path: string, harness: string }[] {
  const config = ghAppAuthConfigRel(provider);
  return [
    { path: `.pact/gh-app-${provider}.gitconfig`, harness: PACT_ID },
    { path: '.pact/github.json', harness: PACT_ID },
    { path: IDENTITY_RECORD_REL, harness: PACT_ID },
    { path: config, harness: config.startsWith(`${GH_APP_AUTH_DATA_REL}/`) ? provider : PACT_ID },
    { path: ghAppAuthSetupRel(provider), harness: PACT_ID },
    ...(provider === 'codex' ? [{ path: CODEX_IDENTITY_RULES_REL, harness: provider }] : []),
    ...(provider === 'antigravity' ? [{ path: ANTIGRAVITY_CONFIG_REL, harness: provider }, { path: AG_CLI_SETTINGS, harness: provider }] : []),
  ];
}

/** What the look at settings.json reads: today's mode and rules, the guard's hook, then every other entry of the pact's. */
export function settingsLooks({ claude, guardOn, entries, recorded, merged }: { claude: boolean, guardOn: boolean, entries: any[], recorded: any[], merged: Map<string, any> | null }): Look[] {
  const hook = guardOn ? entries.filter(e => e.key === 'hooks.PreToolUse') : [];
  const rest = entries.filter(e => !hook.includes(e));
  // An entry the last install recorded and the merge took out.
  const gone = merged === null ? [] : recorded.filter(e => entryDrift([e], merged).length > 0);
  return [
    ...(claude ? [{ kind: 'entries' as const, ok: 'settings.json (auto mode, no retired ask rules)', bad: 'settings.json (auto mode is off or a retired ask rule remains)', holds: holdsSettings(guardHolds) }] : []),
    ...(merged !== null && guardOn ? [{ kind: 'entries' as const, ok: 'settings.json (PreToolUse guard hook)', bad: 'settings.json (PreToolUse guard hook is not there)', holds: holdsSettings(now => hook.length > 0 && !entryDrift(hook, now).length) }] : []),
    ...(rest.length || gone.length ? [{ kind: 'entries' as const, ok: "settings.json (the pact's entries)", bad: "settings.json (an entry of the pact's is missing, or one it took out is there)", holds: holdsSettings(now => !entryDrift(rest, now).length && gone.every(e => entryDrift([e], now).length > 0)) }] : []),
  ];
}

/** What the look at a hooks file reads: each hook the pact keeps there, and each it took out. `f` is the file's plan. */
export function hooksLook(f: { path: string, want: any[], recorded: any[], entries: any[], merged: Map<string, any> }): Look {
  const gone = f.recorded.filter(e => guardDrift({ recorded: [e] }, f.merged).length > 0);
  // Only the pact's status line is merged into the CLI's settings file.
  const what = f.path === AG_CLI_SETTINGS ? 'status line' : 'pact-guard hook';
  return {
    kind: 'entries',
    ok: `${f.path} (${f.want.length ? what : `the pact's ${what} taken out`})`,
    bad: `${f.path} (the ${what} is ${f.want.length ? 'not' : 'still'} there)`,
    holds: text => {
      const now = text === null ? (f.want.length ? null : new Map()) : readSettings(text);
      return now !== null && !guardDrift({ recorded: f.entries }, now).length && gone.every(e => guardDrift({ recorded: [e] }, now).length > 0);
    },
  };
}

/** What the look at Codex's config.toml reads. */
export const codexLook = (kept: Parameters<typeof codexConfigHolds>[1]): Look => ({ kind: 'entries', ok: `${CODEX_CONFIG_REL} (the pact's keys)`, bad: `${CODEX_CONFIG_REL} (a key of the pact's is missing, or one it took out is there)`, holds: text => codexConfigHolds(text, kept) });

/** What the look at an Antigravity settings file reads: `hold` says whether the text holds the plan's grants. */
export const grantsLook = (path: string, hold: (text: string) => boolean): Look => ({ kind: 'entries', ok: `${path} (the pact's grants)`, bad: `${path} (a grant of the pact's is missing, or one it took out is there)`, holds: text => hold(text ?? '{}') });

/** What the look at an agent gitconfig reads while it holds the placeholder: the pact's part, which comes first. */
export const placeholderLook = (path: string): Look => ({ kind: 'entries', ok: `${path} (the helper reset)`, bad: `${path} (the helper reset is not there)`, holds: text => text !== null && text.startsWith(IDENTITY_GITCONFIG_PLACEHOLDER) });

/**
 * The list. `files` maps each installed path to its hash; `written`, `deleted`
 * and `removals` are the plan's; `live(rel)` is the state the plan read;
 * `shared` holds each file whose bytes a merge read (its path, harness, whether
 * this apply writes it, the hash of those bytes or null for none, its looks);
 * `step` holds each file the identity step may write, `plain` false where the
 * backup can't copy it.
 */
export function changeList({ files, written, deleted, removals, live, harnessOf, packages, links, shared, step, record }: {
  files: Map<string, string>,
  written: ReadonlySet<string>,
  deleted: Iterable<string>,
  removals: Iterable<string>,
  live: (rel: string) => { exists: boolean, sha256: string | null },
  harnessOf: (rel: string) => string,
  packages: { path: string, tree: string, writes: boolean } | null,
  links: { keep: any[], add: any[], remove: any[] },
  shared: { path: string, harness: string, writes: boolean, sha256: string | null, looks: Look[] }[],
  step: { path: string, harness: string, plain: boolean }[],
  record: string | null,
}): Listed[] {
  const list = new Map<string, Listed>();
  const add = (e: Omit<Listed, 'leftOut'> & { leftOut?: boolean }) => {
    const had = list.get(e.path);
    if (!had) return void list.set(e.path, { leftOut: false, ...e });
    // Two parts of the plan change one file: one entry, with both looks. The runner's own write is never left out.
    had.leftOut = had.writes ? had.leftOut : e.leftOut ?? false;
    had.writes ||= e.writes;
    had.looks.push(...e.looks);
  };
  const now = (rel: string) => (live(rel).exists ? { was: 'file' as const, sha256: live(rel).sha256 } : { was: 'absent' as const, sha256: null });
  const read = (sha256: string | null) => ({ was: sha256 === null ? 'absent' as const : 'file' as const, sha256 });
  for (const [path, sha256] of files) add({ path, harness: harnessOf(path), writes: written.has(path), ...now(path), looks: [{ kind: 'bytes', sha256 }] });
  // Whatever stands at a path to delete is a copy the backup owes, so one it can't read refuses there (backup-source).
  for (const path of [...deleted, ...removals]) add({ path, harness: harnessOf(path), writes: true, was: 'file', sha256: live(path).sha256, looks: [{ kind: 'deleted' }] });
  if (packages !== null) add({ path: packages.path, harness: PACT_ID, writes: packages.writes, was: 'folder', sha256: null, looks: [{ kind: 'packages', tree: packages.tree }] });
  const link = (l: { path: string, harness: string, target: string }) => ({ path: l.path, harness: l.harness, sha256: null });
  for (const l of links.keep) add({ ...link(l), writes: false, was: 'link', target: l.target, looks: [{ kind: 'link', target: l.target }] });
  const copied = [...list.keys()];
  for (const l of links.add) add({ ...link(l), writes: true, was: copied.some(rel => rel.startsWith(`${l.path}/`)) ? 'folder' : 'absent', looks: [{ kind: 'link', target: l.target }] });
  for (const l of links.remove) add({ ...link(l), writes: true, was: 'link', target: l.target, looks: [{ kind: 'unlinked' }] });
  for (const f of shared) add({ path: f.path, harness: f.harness, writes: f.writes, ...read(f.sha256), looks: f.looks });
  add({ path: RECORD_REL, harness: PACT_ID, writes: true, ...read(record), looks: [{ kind: 'record' }] });
  for (const f of step) add({ path: f.path, harness: f.harness, writes: true, ...(f.plain ? now(f.path) : { was: 'file' as const, sha256: null }), looks: [], leftOut: !f.plain });
  return [...list.values()];
}

/** The dry run's note for each file the backup leaves out: information, and no reason to stop. */
export const leftOutLines = (list: Listed[]) => list.filter(e => e.leftOut).map(e => `NOTE: ~/${formatPlain(e.path)} is reached through a link, or is not a file, so the backup holds no copy of it. Keep one of your own if you may want it back.`);
