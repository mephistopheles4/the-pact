// The backup an apply takes first, and the prune of old ones.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { PACT_ID, RECORD_REL, formatPlain, refuse } from './install-core.mts';

export const BACKUPS_REL = '.pact/backups';
export const BACKUP_FORMAT = 'pact-backup-2';
/** A backup's folder name: the UTC time to the millisecond, the commit's short id, and a free suffix when that is taken. */
export const BACKUP_NAME_RE = /^\d{8}T\d{9}Z-[0-9a-f]{7}(-(0[2-9]|[1-9][0-9]))?$/;
export const backupName = (date, commit) => `${date.toISOString().replace(/[-:.]/g, '')}-${commit.slice(0, 7)}`;
/** What a run that ends between BACKUP STARTED and CHECKS DONE says, other than by the backup's own refusal. */
export const STAGING_LEFT = '.pact/backups may hold a staging folder with a copy of your settings: check it and delete it; the next dry run names it.';
export const backupKept = name => `The files it replaced are in ${BACKUPS_REL}/${name}; see Undo an apply in docs/install.md.`;

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The backup's entries, sorted by path (S7), each naming its harness: each
 * path the apply overwrites or deletes, with the hash the plan read
 * (`live(rel)`, memoised for the run); each path it adds, as absent; each
 * settings file the apply writes (`settings`: its path, harness and the hash of
 * the bytes the merge read, or null when it creates the file); the record
 * (`record`: its hash, or null when there is none).
 */
export function backupEntries({ copy, add, live, settings = [], record, harnessOf = () => PACT_ID, links = { add: [], remove: [] } }: { copy: Iterable<string>, add: Iterable<string>, live: (rel: string) => any, settings?: any[], record: any, harnessOf?: (rel: string) => string, links?: { add: any[], remove: any[] } }) {
  const out = [];
  for (const rel of copy) {
    const s = live(rel);
    if (!s || !s.file || !s.sha256) refuse('backup-source', `${formatPlain(rel)} is not a plain file, so the backup cannot copy it.`);
    out.push({ path: rel, harness: harnessOf(rel), was: 'file', sha256: s.sha256 });
  }
  for (const rel of add) out.push({ path: rel, harness: harnessOf(rel), was: 'absent' });
  // A copied skill folder that becomes a link was there: its files are listed above, so the folder is not listed as absent.
  const wasCopy = out.map(e => e.path);
  for (const l of links.add) if (!wasCopy.some(rel => rel.startsWith(`${l.path}/`))) out.push({ path: l.path, harness: l.harness, was: 'absent' });
  for (const l of links.remove) out.push({ path: l.path, harness: l.harness, was: 'link', target: l.target });
  const one = (path, harness, sha) => (sha === null ? { path, harness, was: 'absent' } : { path, harness, was: 'file', sha256: sha });
  for (const f of settings) out.push(one(f.path, f.harness, f.sha256));
  out.push(one(RECORD_REL, PACT_ID, record));
  return out.sort(byPath);
}

/** The manifest, written last into a backup: two-space JSON, keys in a fixed order, entries sorted by path. */
export function manifestText({ commit, created, entries }) {
  const listed = [...entries].sort(byPath).map(e => (e.was === 'file' ? { path: e.path, harness: e.harness, was: 'file', sha256: e.sha256, bytes: e.bytes } : { path: e.path, harness: e.harness, was: e.was, ...(e.was === 'link' ? { target: e.target } : {}) }));
  return `${JSON.stringify({ format: BACKUP_FORMAT, commit, created, entries: listed }, null, 2)}\n`;
}

/** The dry run's backup line (S9): how many files the apply will copy, and whether settings.json is one. */
export const backupLine = (count, settings) => `Backup: ${count} file(s) to copy into ${BACKUPS_REL}/ before the first write${settings ? ' (settings.json included)' : ''}`;

/** The dry run's warning for staging folders an earlier apply left (S9): each name cleaned. */
export const stagingLine = names => `WARN: ${BACKUPS_REL} holds ${names.length} leftover staging folder(s) (${names.map(formatPlain).join(', ')}); each may hold a copy of your settings. Check and delete them; --apply refuses while they are there.`;

/** How many backups the prune keeps by name, this run's included (S8). */
export const BACKUP_KEEP = 10;
export const MANIFEST_CAP = 1024 * 1024;

/**
 * A backup candidate from its manifest's text (S8): null unless it is a
 * JSON object of this format with a list of entries. `noRecord` is true when
 * the backup was taken with no install record before it (q8).
 */
export function readManifest(name, text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object' || m.format !== BACKUP_FORMAT || !Array.isArray(m.entries)) return null;
  return { name, noRecord: m.entries.some(e => e && e.path === RECORD_REL && e.was === 'absent') };
}

/**
 * Which candidates the prune removes (S8), oldest first: it keeps the ten
 * newest, this run's (`own`) included, every one named after this run's, and
 * every one taken with no record. `later` counts those named after this run's.
 */
export function pruneSelect(candidates, own) {
  const rest = candidates.filter(c => c.name <= own).sort((a, b) => (a.name < b.name ? 1 : -1));
  const keep = new Set([own, ...rest.slice(0, BACKUP_KEEP).map(c => c.name)]);
  return { remove: rest.filter(c => !keep.has(c.name) && !c.noRecord).map(c => c.name).reverse(), later: candidates.filter(c => c.name > own).length };
}

/** The non-candidates line, for the dry run and the apply (S8): entries the prune never touches. */
export const othersLine = n => `WARN: ${BACKUPS_REL} holds ${n} entry(ies) the install does not recognise as backups; the prune leaves them as they are, and they may hold copies of your settings.`;

/** What the apply prints after its prune (S9): each pruned name, then the warnings. */
export function pruneLines({ pruned, later, others, failed }) {
  const out = [];
  if (pruned.length) out.push(`pruned ${pruned.length} old backup(s)`, ...pruned.map(n => `  ${formatPlain(n)}`));
  if (later) out.push(`WARN: ${BACKUPS_REL} holds ${later} backup(s) named later than this run's; the prune leaves them, and they may hold copies of your settings.`);
  if (others) out.push(othersLine(others));
  if (failed) out.push(`WARN: the prune of old backups in ${BACKUPS_REL} stopped on an error; what is left there is safe to keep, and the next apply tries again.`);
  return out;
}

/** The backup step's refusals (S7). A refusal after a full clean-up keeps "Nothing was changed."; one whose clean-up failed names the staging folder. */
export const backupStops = Object.freeze({
  link: rel => refuse('backup-link', `${formatPlain(rel)}, on the backup's path, is a link, another reparse point or not what the backup expects; move it out of the way, then run the install again.`),
  stagingLeft: n => refuse('backup-staging-left', `${BACKUPS_REL} holds ${n} staging folder(s) an earlier apply left; each may hold a copy of your settings. Check and delete them, then run the install again.`),
  nameTaken: () => refuse('backup-name-taken', `no free backup name is left in ${BACKUPS_REL} for this millisecond; run the install again.`),
  failed: () => refuse('backup-failed', 'the backup of the files this install replaces could not be written in full; check free space and that you can write to .pact/backups, then run the install again.'),
  cleanup: stagingRel => refuse('backup-cleanup', 'the backup failed, and what it wrote could not be removed.', `${stagingRel} may hold a copy of your settings: check it and delete it, then run the install again.`),
});
