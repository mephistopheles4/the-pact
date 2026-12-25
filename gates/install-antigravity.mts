// Antigravity's files: its permission grants, and the read grants and Windows
// folder rights its sandbox needs.
// Decisions only, with no I/O, as gates/install-core.mts says. Nothing here runs on import.
import { GH_GRANT_START, GIT_NETWORK, gitGrantStart, posterGrantStart } from '../pact/guard/github-commands.mts';
import { formatPlain, refuse } from './install-core.mts';

/** The Windows AppContainer SID granted read-only/traverse ACLs for Antigravity's terminal sandbox (PACT-351 S2). */
export const APP_CONTAINER_SID = '*S-1-15-2-1';
const GRANT_PREFIX = 'command(regex:^';
// PowerShell reads U+2018-U+201B and U+201C-U+201F as quotes too, while POSIX shells do not;
// literal UTF-8 characters keep the rule valid in Go's RE2 (which rejects \uXXXX).
const GRANT_NO_PAREN = '[^;&|`$()<>\\r\\n]';
const GRANT_DQUOTE_CHARS = '"\u201C-\u201F';
const GRANT_SQUOTE_CHARS = '\'\u2018-\u201B';
const GRANT_SAFE_UNQUOTED = `[^;&|\`$()<>\\r\\n${GRANT_DQUOTE_CHARS}${GRANT_SQUOTE_CHARS}\\\\]`;
const GRANT_SAFE_DQUOTED = `[^;&|\`$<>\\r\\n${GRANT_DQUOTE_CHARS}\\\\]`;
const GRANT_SAFE_SQUOTED = `[^;&|\`$<>\\r\\n${GRANT_SQUOTE_CHARS}\\\\]`;
// Plain alternation (no lookahead, for RE2): either the flat no-paren class (so nothing previously
// accepted starts prompting) or a body where parentheses appear only inside matching ASCII quotes
// (allowing the other quote kind inside, never escaped or curly quotes of the enclosing kind).
const GRANT_ARG_BODY = `(?:${GRANT_SAFE_UNQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_UNQUOTED})|"(?:${GRANT_SAFE_DQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_DQUOTED}))*"|'(?:${GRANT_SAFE_SQUOTED}|\\\\(?:\\\\|${GRANT_SAFE_SQUOTED}))*')+`;
const GRANT_TAIL_BODY = `(?:${GRANT_NO_PAREN}+|${GRANT_ARG_BODY})`;
const GRANT_TAIL = `${GRANT_TAIL_BODY}$)`;
const GRANT_GIT_TAIL = `(?:${GIT_NETWORK.join('|')})(?: ${GRANT_TAIL_BODY})?$)`;
// How an install knows the grants it wrote, older ones too. Written by hand on purpose: they stay as they are when a form
// in github-commands.mjs changes, so the grants an older install wrote are still replaced (PACT-378).
const GRANT_GH_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?gh app-auth exec --repo github\\\.com\//;
const GRANT_GIT_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?git -c "include\\\.path=/;
const GRANT_POSTER_RE = /^(?:command\()?(?:unsandboxed\()?regex:\^?node [^\r\n]*(?:\/|\\\\)\\?\.pact(?:\/|\\\\)tools(?:\/|\\\\)poster\\?\.mjs(?:["']\))?\s/;
/**
 * Antigravity's grants for its two identity forms (PACT-287 S3.D8, PACT-370): `command(regex:^...$)`, the same in
 * `~/.gemini/antigravity-cli/settings.json` (`agy acp`) and `~/.gemini/config/config.json`, whose older
 * `command(unsandboxed(regex:^...$))` form Antigravity refuses (PACT-423).
 */
export function antigravityIdentityGrants(gitconfigLiteral: string | null) {
  return [
    `${GRANT_PREFIX}${GH_GRANT_START}${GRANT_TAIL}`,
    ...(gitconfigLiteral ? [`${GRANT_PREFIX}${gitGrantStart(gitconfigLiteral)}${GRANT_GIT_TAIL}`] : []),
  ];
}
/**
 * Antigravity's anchored grant for `poster.mjs` (PACT-370), its path in quotes, or bare where the rules teach it bare
 * (PACT-390). Without a literal path, none.
 */
export function antigravityPosterGrant(posterLiteral: string | null) {
  return posterLiteral ? [`${GRANT_PREFIX}${posterGrantStart(posterLiteral)}${GRANT_TAIL}`] : [];
}
/**
 * Whether a grant is the pact's to replace under agent-identity: one of its identity grants (current `command(regex:...)`
 * or prior `unsandboxed(regex:...)` form), or one naming the retired gh-app.mjs.
 */
export const isIdentityGrant = (g: unknown) => typeof g === 'string' && (GRANT_GH_RE.test(g) || GRANT_GIT_RE.test(g) || /\.pact\/tools\/gh-app\\?\.mjs/.test(g));
/**
 * Whether a grant is a pact-managed regex grant for `poster.mjs` (canonical or prior/hand-copied variant).
 * Plain non-regex user rules are left alone.
 */
export const isPosterGrant = (g: unknown) => typeof g === 'string' && GRANT_POSTER_RE.test(g);

/** Normalizes slashes and drops trailing separators (preserving root `/` and drive root `C:/`). */
function normDir(p: string, platform: string) {
  let s = String(p).replaceAll('\\', '/');
  if (platform === 'win32') {
    if (/^[A-Za-z]:$/.test(s)) return `${s}/`;
    if (/^[A-Za-z]:\/+$/.test(s)) return `${s.slice(0, 2)}/`;
    return s.replace(/\/+$/, '');
  }
  return s === '/' ? '/' : s.replace(/\/+$/, '') || '/';
}

/** Whether `dir` is a path safe to grant read/RX access on for node (PACT-351 S2). */
export function isUnsafeNodeDir(dir: string, home: string, platform: string) {
  const win = platform === 'win32';
  const fold = (s: string) => (win ? s.toLowerCase() : s);
  const d = fold(normDir(dir, platform));
  const h = fold(normDir(home, platform));
  if (!d || d === '/' || (win && /^[a-z]:\/?$/.test(d))) return true;
  if (d === h) return true;
  const prefix = d.endsWith('/') ? d : `${d}/`;
  for (const rel of ['.pact', '.ssh', '.config']) {
    const target = `${h}/${rel}`;
    if (target === d || target.startsWith(prefix)) return true;
  }
  for (const bin of ['.local/bin', 'bin']) {
    if (d === `${h}/${bin}`) return true;
  }
  return false;
}

/** Whether a POSIX node directory is already mounted read-only by Antigravity's sandbox defaults. */
export const isSystemNodeDir = (dir: string) => /^\/(?:usr|bin|opt\/homebrew)(?:\/|$)/.test(normDir(dir, 'linux'));

/** Redacts a leading home path prefix to `~` and cleans control characters for output (PACT-351 S2). */
export function redactHomePath(target: string, home: string) {
  const t = String(target).replaceAll('\\', '/');
  const h = String(home).replaceAll('\\', '/').replace(/\/+$/, '');
  if (h && t.toLowerCase() === h.toLowerCase()) return '~';
  if (h && t.toLowerCase().startsWith(`${h.toLowerCase()}/`)) return `~${t.slice(h.length)}`;
  return formatPlain(t);
}

/** Parent folder of a path string without importing `node:path`. */
function parentPath(p: string) {
  const win = /^[A-Za-z]:[\\/]/.test(p);
  const s = normDir(p, win ? 'win32' : 'linux');
  const i = s.lastIndexOf('/');
  if (i <= 0) return win && /^[A-Za-z]:/.test(s) ? `${s.slice(0, 2)}\\` : '/';
  const out = s.slice(0, i);
  if (win && /^[A-Za-z]:$/.test(out)) return `${out}\\`;
  return win ? out.replaceAll('/', '\\') : out;
}

/** Intermediate directories strictly between `home` and `dir` (only when `dir` is strictly inside `home`). */
function intermediateWinDirs(home: string, dir: string) {
  const h = normDir(home, 'win32');
  const d = normDir(dir, 'win32');
  if (!d.toLowerCase().startsWith(`${h.toLowerCase()}/`)) return [];
  const parts = d.slice(h.length + 1).split('/').filter(Boolean);
  const out = [];
  let cur = h;
  for (let i = 0; i < parts.length - 1; i++) {
    cur = `${cur}/${parts[i]}`;
    out.push(cur.replaceAll('/', '\\'));
  }
  return out;
}

/**
 * Planned Windows AppContainer ACL targets for Antigravity auto mode (PACT-351 S2):
 * RX-only on `.pact/tools`, `.pact/deps`, `dirname(nodeReal)` (or `nodeReal` alone when unsafe),
 * non-inheritable `(RX)` on `.pact/deps-load.mjs`, and traverse-only `(X)` on `.pact` and
 * intermediate directories between `<H>` and `nodeReal`'s folder.
 */
export function antigravityWindowsAclTargets({ home, nodeReal }: { home: string, nodeReal: string }): { targets: { path: string, grant: string, required: 'RX' | 'X', kind: 'traverse' | 'dir' | 'file' | 'node-dir' | 'node-file' }[], warnings: string[] } {
  const h = normDir(home, 'win32').replaceAll('/', '\\');
  const byKey = new Map();
  const warnings = [];
  const add = (path: string, grant: string, required: 'RX' | 'X', kind: 'traverse' | 'dir' | 'file' | 'node-dir' | 'node-file') => {
    const key = path.toLowerCase();
    const prev = byKey.get(key);
    if (prev && (prev.required === 'RX' || required === 'X')) return;
    byKey.set(key, { path, grant, required, kind });
  };
  add(`${h}\\.pact`, '(X)', 'X', 'traverse');
  add(`${h}\\.pact\\tools`, '(OI)(CI)(RX)', 'RX', 'dir');
  add(`${h}\\.pact\\deps`, '(OI)(CI)(RX)', 'RX', 'dir');
  add(`${h}\\.pact\\deps-load.mjs`, '(RX)', 'RX', 'file');
  const nodeDir = parentPath(nodeReal);
  const unsafe = isUnsafeNodeDir(nodeDir, home, 'win32');
  for (const mid of intermediateWinDirs(home, nodeDir)) add(mid, '(X)', 'X', 'traverse');
  if (unsafe) {
    add(nodeReal, '(RX)', 'RX', 'node-file');
    warnings.push(`node sits in ${redactHomePath(nodeDir, home)}, which is too broad for an AppContainer folder ACL; granting (RX) on ${redactHomePath(nodeReal, home)} alone.`);
  } else {
    add(nodeDir, '(OI)(CI)(RX)', 'RX', 'node-dir');
  }
  return { targets: [...byKey.values()], warnings };
}

/**
 * Locale-independent check whether `icacls.exe <path>` output grants ALL APPLICATION PACKAGES
 * (`*S-1-15-2-1`) the required right (`RX` or `X`), including inherited `(I)` ACEs.
 */
export function icaclsHasAppContainer(output: string, required: 'RX' | 'X' = 'RX') {
  const skip = new Set(['I', 'OI', 'CI', 'NP', 'ID', 'S']);
  for (const line of String(output).split(/\r?\n/)) {
    const m = /(?:^|\s)(?:APPLICATION PACKAGE AUTHORITY\\)?(?:\*?S-1-15-2-1|ALL APPLICATION PACKAGES):([^\s]+)/i.exec(line);
    if (!m) continue;
    const tokens = new Set();
    let ignore = false;
    for (const g of m[1].matchAll(/\(([^)]+)\)/g)) {
      for (const tok of g[1].toUpperCase().split(',')) {
        const t = tok.trim();
        if (t === 'IO' || t === 'DENY' || t === 'N') ignore = true;
        else if (t && !skip.has(t)) tokens.add(t);
      }
    }
    if (ignore) continue;
    if (tokens.has('F') || tokens.has('M') || tokens.has('RX')) return true;
    if (required === 'X' && (tokens.has('X') || tokens.has('GE'))) return true;
    if (required === 'RX' && (tokens.has('R') || tokens.has('GR')) && (tokens.has('X') || tokens.has('GE'))) return true;
  }
  return false;
}

/**
 * Linux/macOS sandbox read-only `read_file(...)` grant plan for Antigravity auto mode (PACT-351 S2).
 * Returns the desired entries, any safety-guard warning (with `NEXT:`), and a predicate matching
 * only S2's managed entries (fixed pact paths, current wanted, and any `recorded` earlier entries)
 * so identity grants and owner-written grants are never clobbered.
 */
export function antigravitySandboxReadPlan({ home, nodeDir, platform, recorded = [] }: { home: string, nodeDir: string | null, platform: string, recorded?: readonly string[] }): { wanted: string[], warnings: string[], isOurs: (g: unknown) => boolean } {
  const h = normDir(home, platform).replace(/\/+$/, '');
  const pactWanted = [
    `read_file(${h}/.pact/tools/)`,
    `read_file(${h}/.pact/deps/)`,
    `read_file(${h}/.pact/deps-load.mjs)`,
  ];
  const wanted = [...pactWanted];
  const warnings = [];
  if (nodeDir) {
    const nd = normDir(nodeDir, platform);
    if (!isSystemNodeDir(nd)) {
      if (isUnsafeNodeDir(nd, home, platform)) {
        warnings.push(`node sits in ${redactHomePath(nd, home)}, which is too broad for a sandbox read_file grant; skipping it so personal files stay protected. NEXT: install node under a version manager folder (such as ~/.mise or ~/.nvm) so Antigravity can mount it read-only.`);
      } else {
        wanted.push(`read_file(${nd.endsWith('/') ? nd : `${nd}/`})`);
      }
    }
  }
  const managed = new Set([...pactWanted, ...wanted, ...recorded]);
  const isOurs = (g: unknown) => typeof g === 'string' && managed.has(g);
  return { wanted, warnings, isOurs };
}

/**
 * Whether an absent Windows AppContainer ACL target will be created by this run's plan (PACT-351 S2).
 * Matches any planned file path at or strictly under `target` (case-insensitive, normalized slashes),
 * including `<home>/.pact/deps` when `depsWill` is true (packages install).
 */
export function aclTargetPlanned(target: string, home: string, plannedRels: Iterable<string>, depsWill: boolean = false) {
  const t = normDir(target, 'win32').toLowerCase();
  const h = normDir(home, 'win32').toLowerCase();
  const depsPath = `${h}/.pact/deps`;
  if (depsWill && (depsPath === t || depsPath.startsWith(`${t}/`))) return true;
  for (const rel of plannedRels) {
    const p = normDir(`${h}/${rel}`, 'win32').toLowerCase();
    if (p === t || p.startsWith(`${t}/`)) return true;
  }
  return false;
}

/**
 * Applies pending Windows AppContainer ACL grants via callbacks, throwing `Refusal('antigravity-acl', ...)`
 * with the target path redacted to `~` if any grant fails (PACT-351 S2), or `'antigravity-acl-time'` if it ran out of time.
 */
export function applyAntigravityWindowsAcls(pending: readonly { path: string, grant: string }[], { present, grant, home, say }: { present: (p: string) => boolean, grant: (p: string, g: string) => { ok: boolean, status: number | null, timedOut?: boolean }, home: string, say: (line: string) => void }) {
  for (const t of pending) {
    if (!present(t.path)) continue;
    const res = grant(t.path, t.grant);
    if (res.timedOut) refuse('antigravity-acl-time', `icacls ran out of time granting ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)}.`);
    if (!res.ok) refuse('antigravity-acl', `icacls could not grant ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)} (exit ${res.status ?? 'none'}).`);
    say(`granted ${t.grant} for ${APP_CONTAINER_SID} on ${redactHomePath(t.path, home)}`);
  }
}

/**
 * Replaces grants matched by `isOurs` with `wanted` while keeping every other grant in order.
 * If the entries matching `isOurs` already match `wanted` exactly in order (e.g. canonical hand-copied rules),
 * returns `{ changed: false, removed: [], next: allow }` so nothing moves unnecessarily.
 */
function replaceAllowGrants(allow: unknown[], wanted: string[], isOurs: (g: unknown) => boolean) {
  const existing = allow.filter(isOurs);
  if (existing.length === wanted.length && existing.every((g, i) => g === wanted[i])) {
    return { changed: false, removed: [], next: allow };
  }
  const next = [...allow.filter(g => !isOurs(g)), ...wanted];
  const removed = existing.filter((g: unknown) => typeof g !== 'string' || !wanted.includes(g));
  return { changed: next.length !== allow.length || next.some((g, i) => g !== allow[i]), removed, next };
}

/**
 * Whether the allow list at `path` in an Antigravity settings text holds every grant the steps want, and no other
 * grant they count as the pact's (PACT-470). The order and a repeat are the owner's. False when the text can't be read.
 */
export function antigravityGrantsHold(text: string, path: readonly string[], steps: readonly (readonly [string[], (g: unknown) => boolean])[]) {
  let at: any;
  try {
    at = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return false;
  }
  for (const key of path) at = at?.[key];
  const allow: unknown = at ?? [];
  const wanted = steps.flatMap(([grants]) => grants);
  return Array.isArray(allow) && wanted.every(g => allow.includes(g)) && !allow.some(g => !wanted.includes(g) && steps.some(([, isOurs]) => isOurs(g)));
}

/**
 * Antigravity's config text with `wanted` replacing only the grants matched by `isOurs` (defaulting to
 * `isIdentityGrant`) in `userSettings.globalPermissionGrants.allow`. Every other grant and key stays in order.
 * Strips a leading UTF-8 BOM on read. Written as Antigravity writes it, two-space indent with `&`, `<` and `>` escaped.
 * `{ changed: false }` when nothing moves; null when the text isn't a JSON object, or a key on the way is something else.
 */
export function antigravityGrantsNext(text: string, wanted: string[], isOurs: (g: unknown) => boolean = isIdentityGrant) {
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  let doc;
  try {
    doc = JSON.parse(clean);
  } catch {
    return null;
  }
  const obj = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(doc)) return null;
  if (doc.userSettings !== undefined && !obj(doc.userSettings)) return null;
  const us = doc.userSettings ?? {};
  if (us.globalPermissionGrants !== undefined && !obj(us.globalPermissionGrants)) return null;
  const grants = us.globalPermissionGrants ?? {};
  if (grants.allow !== undefined && !Array.isArray(grants.allow)) return null;
  const allow = grants.allow ?? [];
  const { changed, removed, next } = replaceAllowGrants(allow, wanted, isOurs);
  if (!changed) return { changed: false, removed: [] as unknown[] };
  doc.userSettings = { ...us, globalPermissionGrants: { ...grants, allow: next } };
  const body = JSON.stringify(doc, null, 2).replace(/[&<>]/g, c => `\\u00${c.charCodeAt(0).toString(16)}`);
  return { changed: true, removed, text: clean.endsWith('\n') ? `${body}\n` : body };
}

/**
 * Antigravity CLI/ACP `settings.json` text with `wanted` replacing only the entries matched by `isOurs`
 * in `permissions.allow` (PACT-370). Strips a leading UTF-8 BOM on read, preserves all other keys and entries
 * (`deny`, `ask`, unknown fields), deletes empty `allow` (and empty `permissions` if no other keys remain),
 * and never deletes the file. Returns `{ changed: false }` when nothing moves, or `null` when invalid JSON.
 */
export function antigravitySettingsAllowNext(text: string, wanted: string[], isOurs: (g: unknown) => boolean) {
  const clean = text.startsWith('\uFEFF') ? text.slice(1) : text;
  let doc;
  try {
    doc = JSON.parse(clean);
  } catch {
    return null;
  }
  const obj = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(doc)) return null;
  if (doc.permissions !== undefined && !obj(doc.permissions)) return null;
  const perms = doc.permissions ?? {};
  if (perms.allow !== undefined && !Array.isArray(perms.allow)) return null;
  const allow = perms.allow ?? [];
  const { changed, removed, next } = replaceAllowGrants(allow, wanted, isOurs);
  if (!changed) return { changed: false, removed: [] as unknown[] };
  if (next.length === 0) {
    const rest = { ...perms };
    delete rest.allow;
    if (Object.keys(rest).length === 0) delete doc.permissions;
    else doc.permissions = rest;
  } else {
    doc.permissions = { ...perms, allow: next };
  }
  const body = JSON.stringify(doc, null, 2);
  return { changed: true, removed, text: clean.endsWith('\n') ? `${body}\n` : body };
}
