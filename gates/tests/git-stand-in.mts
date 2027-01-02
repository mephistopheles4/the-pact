// git, as the cleaner's and the release bootstrap's tests need it, in the test's own process (PACT-517): a stand-in for the process call that starts no
// program. A call, an option, a setting or a state it has no model of throws, so a test never passes on an answer it made up.
// The cleaner takes a throw for a failed read, so the stand-in keeps it in `lost`, and the fixture throws it again after the run.
// cleaner-git.test.mts runs the same commands through this and through git, and compares the answers.
//
// What the cleaner reads for itself is on disk as git leaves it: .git with HEAD and config, each worktree's .git file and
// its admin folder. The commits, refs, indexes and stashes are in memory, by git folder. An executable bit is the one change
// to a file it does not see.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Entry = { mode: string; id: string };
type Tree = Map<string, Entry>;
type Index = Map<string, Entry & { tag: string }>;
type Commit = { parents: string[]; tree: Tree; subject: string };
type Store = { common: string; commits: Map<string, Commit>; blobs: Map<string, Buffer>; refs: Map<string, string>; tags: Map<string, string>; symrefs: Map<string, string>; stashes: { commit: string; subject: string }[]; indexes: Map<string, Index> };
// `tags` holds the commit each annotated tag's own id names.
/** The repository a call runs in: its store, the worktree's top folder and the git folder of that worktree. */
type Here = { store: Store; top: string; admin: string };

/** git's own refusal: what it prints on stderr and the exit it ends with. */
class Refused extends Error {
  status: number;
  constructor(message: string, status = 128) {
    super(message);
    this.status = status;
  }
}
const unknown = (what: string): never => {
  throw new Error(`the git stand-in has no model of ${what}\nNEXT: model it in git-stand-in.mts and add it to answersOf in cleaner-git.test.mts, which compares it with git, or move the test there`);
};

const sha = (...parts: (string | Buffer)[]) => parts.reduce((h, p) => h.update(p).update('\0'), createHash('sha1')).digest('hex');
/** The settings the cleaner passes with -c that change no answer here, or only as the commands below say. */
const PINS = /^(?:core\.(?:fsmonitor=false|hooksPath=.*|checkStat=default|trustctime=true)|log\.showSignature=false|status\.showUntrackedFiles=normal|safe\.bareRepository=explicit)$/;
/** Settings in a repository's own config that change what status or a worktree is, and have no model here. */
const UNREAD = /^(?:status\..*|core\.(?:worktree|excludesfile|ignorecase|autocrlf|eol|safecrlf|filemode|symlinks|attributesfile|sparsecheckout.*))$/;
const slashes = (p: string) => p.replaceAll('\\', '/');
const HEX = /^[0-9a-f]{40}$/;

/** Takes `flags` (alone, once), `valued` (with the next argument, or after `=`) out of `args`; the rest, at most `most`, stay in order. */
function options(command: string, args: string[], flags: string[], valued: string[] = [], most = 0) {
  const on = new Set<string>();
  const value = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (on.has(a)) unknown(`git ${command} with ${a} twice`);
    else if (flags.includes(a)) on.add(a);
    else if (valued.includes(a)) value.set(a, args[(i += 1)]);
    else if (eq > 0 && valued.includes(a.slice(0, eq))) value.set(a.slice(0, eq), a.slice(eq + 1));
    else if (a.startsWith('-')) unknown(`git ${command} ${a}`);
    else rest.push(a);
  }
  if (rest.length > most) unknown(`git ${command} ${rest.join(' ')}`);
  return { on, value, rest };
}

// ---------------------------------------------------------------- config files

/** A config file's `key` and `value` pairs in order; the key's section and name in lower case, as git prints them. */
function readConfig(file: string): [string, string][] {
  if (!existsSync(file)) return [];
  const out: [string, string][] = [];
  let section = '';
  for (const [i, raw] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === '' || /^[#;]/.test(line)) continue;
    const head = /^\[([\w.-]+)(?: "((?:[^"\\]|\\.)*)")?\]$/.exec(line);
    const pair = /^([A-Za-z][\w-]*)(?:\s*=\s*(.*))?$/.exec(line);
    if (head) section = head[1].toLowerCase() + (head[2] === undefined ? '' : `.${head[2].replace(/\\(.)/g, '$1')}`);
    else if (pair && section) out.push([`${section}.${pair[1].toLowerCase()}`, (pair[2] ?? 'true').replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))]);
    else unknown(`line ${i + 1} of the config file ${file}`);
  }
  return out;
}
function setConfig(file: string, key: string, value: string) {
  const first = key.indexOf('.');
  const last = key.lastIndexOf('.');
  const sub = first === last ? '' : ` "${key.slice(first + 1, last).replace(/["\\]/g, '\\$&')}"`;
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (readConfig(file).some(([k]) => k === key.toLowerCase())) unknown(`a second value for ${key}`);
  writeFileSync(file, `${before}[${key.slice(0, first)}${sub}]\n\t${key.slice(last + 1)} = "${value.replace(/["\\]/g, '\\$&')}"\n`);
}
function dropSection(file: string, name: string) {
  const at = name.indexOf('.');
  const head = at < 0 ? `[${name}]` : `[${name.slice(0, at)} "${name.slice(at + 1)}"]`;
  const lines = readFileSync(file, 'utf8').split('\n');
  let inside = false;
  let found = false;
  const kept = lines.filter(l => {
    if (l.startsWith('[')) inside = l === head;
    found ||= inside;
    return !inside || l === '';
  });
  if (!found) throw new Refused(`fatal: no such section: ${name}`);
  writeFileSync(file, kept.join('\n'));
}

// ---------------------------------------------------------------- where a call runs

const present = (p: string) => lstatSync(p, { throwIfNoEntry: false }) !== undefined;
const firstLine = (p: string) => readFileSync(p, 'utf8').replace(/[\r\n]+$/, '');

export function gitStandIn(): any {
  const stores = new Map<string, Store>();
  let tick = 0;

  function here(dir: string): Here {
    for (let top = resolve(dir); ; top = dirname(top)) {
      const dot = join(top, '.git');
      if (present(dot)) {
        const admin = lstatSync(dot).isDirectory() ? dot : resolve(top, firstLine(dot).replace(/^gitdir: /, ''));
        const common = present(join(admin, 'commondir')) ? resolve(admin, firstLine(join(admin, 'commondir'))) : admin;
        const store = stores.get(common);
        if (!present(join(admin, 'HEAD'))) throw new Refused(`fatal: not a git repository: ${slashes(admin)}`);
        if (!store) return unknown(`a command in ${admin}, a clone or a repository it did not make`);
        return { store, top, admin };
      }
      if (dirname(top) === top) throw new Refused('fatal: not a git repository (or any of the parent directories): .git');
    }
  }

  // -------------------------------------------------------------- refs and commits

  const headOf = (admin: string) => {
    const text = firstLine(join(admin, 'HEAD'));
    return text.startsWith('ref: ') ? { ref: text.slice(5), id: null } : { ref: null, id: text };
  };
  const refId = (s: Store, ref: string): string | undefined => s.refs.get(s.symrefs.get(ref) ?? ref);
  const tipOf = (h: Here) => {
    const { ref, id } = headOf(h.admin);
    return ref ? refId(h.store, ref) : id ?? undefined;
  };
  function rev(h: Here, name: string): string {
    if (/[\^:{]|\.\.|~(?!1$)/.test(name)) unknown(`the revision ${name}`);
    const up = /^(.*)~1$/.exec(name);
    if (up) return h.store.commits.get(rev(h, up[1]))?.parents[0] ?? unknown(`${name} with no parent`);
    const id = name === 'HEAD' ? tipOf(h) : HEX.test(name) ? name : ['', 'refs/', 'refs/tags/', 'refs/heads/', 'refs/remotes/'].map(p => refId(h.store, p + name)).find(Boolean);
    if (!id && /^(?:@|[0-9a-f]{4,})$/.test(name)) unknown(`the revision ${name}`);
    if (!id) throw new Refused(`fatal: Needed a single revision`);
    if (h.store.tags.has(id)) unknown(`the annotated tag ${name} as a revision`);
    return id;
  }
  /** Each ref with its id, a symbolic one with its target's, in git's order. */
  const everyRef = ({ refs, symrefs }: Store) => [...refs, ...[...symrefs].flatMap(([from, to]): [string, string][] => (refs.has(to) ? [[from, refs.get(to) as string]] : []))].sort(([a], [b]) => (a < b ? -1 : 1));
  /** The store a file: address names. */
  function remoteAt(url: string): Store {
    if (!url?.startsWith('file:')) unknown(`the address ${url}`);
    const dir = fileURLToPath(url);
    return stores.get(join(dir, '.git')) ?? (() => { throw new Refused(`fatal: '${slashes(dir)}' does not appear to be a git repository`); })();
  }
  function closure(s: Store, ids: Iterable<string>) {
    const seen = new Set<string>();
    const todo = [...ids];
    while (todo.length) {
      const id = todo.pop() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      todo.push(...(s.commits.get(id) ?? unknown(`commit ${id}`)).parents);
    }
    return seen;
  }
  function makeCommit(s: Store, parents: string[], tree: Tree, subject: string) {
    tick += 1;
    const id = sha('commit', s.common, String(tick), subject);
    s.commits.set(id, { parents, tree: new Map(tree), subject });
    return id;
  }
  /** Moves what HEAD names, its branch or itself. */
  function moveHead(h: Here, id: string) {
    const { ref } = headOf(h.admin);
    if (ref) h.store.refs.set(ref, id);
    else writeFileSync(join(h.admin, 'HEAD'), `${id}\n`);
  }

  // -------------------------------------------------------------- worktrees

  const indexOf = (h: Here) => h.store.indexes.get(h.admin) ?? unknown(`a worktree with no index at ${h.admin}`);
  const treeOf = (h: Here) => h.store.commits.get(tipOf(h) ?? '')?.tree ?? (new Map() as Tree);
  function writeTree(h: Here, from: Tree, to: Tree) {
    const index: Index = h.store.indexes.get(h.admin) ?? new Map();
    for (const p of from.keys()) {
      if (to.has(p)) continue;
      rmSync(join(h.top, p), { force: true });
      index.delete(p);
    }
    for (const [p, e] of to) {
      if (from.get(p)?.id === e.id) continue;
      mkdirSync(dirname(join(h.top, p)), { recursive: true });
      writeFileSync(join(h.top, p), h.store.blobs.get(e.id) as Buffer);
      index.set(p, { ...e, tag: 'H' });
    }
    h.store.indexes.set(h.admin, index);
  }
  type Linked = { path: string; admin: string; head: ReturnType<typeof headOf>; lock: string | null; gone: boolean };
  function linked(s: Store): Linked[] {
    const root = join(s.common, 'worktrees');
    if (!present(root)) return [];
    return readdirSync(root).map(n => join(root, n)).filter(a => present(join(a, 'gitdir'))).map(admin => {
      const dot = resolve(admin, firstLine(join(admin, 'gitdir')));
      const lock = join(admin, 'locked');
      return { path: dirname(dot), admin, head: headOf(admin), lock: present(lock) ? readFileSync(lock, 'utf8').trim() : null, gone: !present(dot) };
    }).sort((a, b) => (slashes(a.path) < slashes(b.path) ? -1 : 1));
  }
  const find = (h: Here, cwd: string, path: string) => linked(h.store).find(w => w.path === resolve(cwd, path)) ?? (() => { throw new Refused(`fatal: '${path}' is not a working tree`); })();
  /** Where a branch is checked out, or null. */
  const usedAt = (s: Store, ref: string) => (headOf(s.common).ref === ref ? dirname(s.common) : linked(s).find(w => w.head.ref === ref)?.path ?? null);

  // -------------------------------------------------------------- status

  /** The patterns of one file: `name`, `name/` and `*.ext`, each matched at any depth. */
  function ignores(h: Here) {
    const lines = [join(h.top, '.gitignore'), join(h.store.common, 'info', 'exclude')].filter(present).flatMap(p => readFileSync(p, 'utf8').split(/\r?\n/)).filter(l => l && !l.startsWith('#'));
    for (const l of lines) if (!/^(?:\*\.)?[\w.-]+\/?$/.test(l)) unknown(`the ignore pattern ${l}`);
    return (name: string, dir: boolean) => lines.some(l => (dir || !l.endsWith('/')) && (l.startsWith('*.') ? name.endsWith(l.slice(1)) : name === l.replace(/\/$/, '')));
  }
  function status(h: Here, { all, ignored }: { all: boolean; ignored: boolean }) {
    const index = indexOf(h);
    const tree = treeOf(h);
    for (const [k] of [join(h.store.common, 'config'), join(h.admin, 'config.worktree')].flatMap(readConfig)) if (UNREAD.test(k)) unknown(`git status with ${k} set`);
    const out: string[] = [];
    for (const p of [...new Set([...index.keys(), ...tree.keys()])].sort()) {
      const i = index.get(p);
      const t = tree.get(p);
      if (i?.mode === '160000' || i?.mode === '120000') unknown('a submodule or a link in the index');
      const x = !i ? 'D' : !t ? 'A' : i.id !== t.id ? 'M' : ' ';
      const file = join(h.top, p);
      if (present(file) && !lstatSync(file).isFile()) unknown('a tracked file replaced by a folder or a link');
      const y = !i || i.tag !== 'H' ? ' ' : !present(file) ? 'D' : sha('blob', readFileSync(file)) !== i.id ? 'M' : ' ';
      if (x !== ' ' || y !== ' ') out.push(`${x}${y} ${p}`);
    }
    const isIgnored = ignores(h);
    const unmodelled = (rel: string, name: string) => {
      if (name === '.gitattributes' || (rel && name === '.gitignore')) unknown(`${name} in ${rel || 'the top folder'}`);
    };
    const untracked: string[] = [];
    const left: string[] = [];
    const tracked = (rel: string) => [...index.keys()].some(p => p.startsWith(`${rel}/`));
    /** Whether a folder holds an untracked file, and an ignored one. */
    const holds = (rel: string): [boolean, boolean] => readdirSync(join(h.top, rel), { withFileTypes: true }).reduce<[boolean, boolean]>(([u, g], e) => {
      unmodelled(rel, e.name);
      if (isIgnored(e.name, e.isDirectory())) return [u, true];
      if (!e.isDirectory()) return [true, g];
      const [u2, g2] = holds(`${rel}/${e.name}`);
      return [u || u2, g || g2];
    }, [false, false]);
    const walk = (rel: string) => {
      for (const e of readdirSync(join(h.top, rel), { withFileTypes: true })) {
        const p = rel ? `${rel}/${e.name}` : e.name;
        unmodelled(rel, e.name);
        if (p === '.git' || index.has(p)) continue;
        if (e.name === '.git') unknown('a repository inside a worktree');
        const dir = e.isDirectory();
        if (isIgnored(e.name, dir)) left.push(dir ? `${p}/` : p);
        else if (!dir) untracked.push(p);
        else if (tracked(p)) walk(p);
        else {
          const [u, g] = holds(p);
          if (u && !all) untracked.push(`${p}/`);
          if (!u && g) left.push(`${p}/`);
          else if (u && (all || g)) {
            const at = untracked.length;
            walk(p);
            if (!all) untracked.splice(at);
          }
        }
      }
    };
    walk('');
    return [...out, ...untracked.sort().map(p => `?? ${p}`), ...(ignored ? left.sort().map(p => `!! ${p}`) : [])];
  }

  // -------------------------------------------------------------- the commands

  const commands: Record<string, (args: string[], cwd: string, pairs: string[]) => string> = {
    version: () => 'git version 2.50.0\n',
    init(args, cwd) {
      const { value } = options('init', args, ['-q'], ['-b']);
      const common = join(cwd, '.git');
      for (const d of ['objects', 'refs', 'info']) mkdirSync(join(common, d), { recursive: true });
      writeFileSync(join(common, 'HEAD'), `ref: refs/heads/${value.get('-b')}\n`);
      writeFileSync(join(common, 'config'), '[core]\n\trepositoryformatversion = 0\n\tbare = false\n');
      writeFileSync(join(common, 'info', 'exclude'), '');
      stores.set(common, { common, commits: new Map(), blobs: new Map(), refs: new Map(), tags: new Map(), symrefs: new Map(), stashes: [], indexes: new Map([[common, new Map()]]) });
      return '';
    },
    add(args, cwd) {
      const h = here(cwd);
      const index = indexOf(h);
      const put = (rel: string) => {
        const at = join(h.top, rel);
        if (!lstatSync(at).isFile()) unknown('git add of anything but a file');
        const data = readFileSync(at);
        const id = sha('blob', data);
        h.store.blobs.set(id, data);
        index.set(rel, { mode: '100644', id, tag: 'H' });
      };
      for (const p of options('add', args, [], [], Infinity).rest) {
        if (p !== '.') put(p);
        else for (const line of status(h, { all: true, ignored: false })) (line[1] === 'D' ? (rel: string) => index.delete(rel) : put)(line.slice(3));
      }
      return '';
    },
    commit(args, cwd) {
      const { on, value } = options('commit', args, ['-q', '--allow-empty'], ['-m']);
      const h = here(cwd);
      const tree: Tree = new Map([...indexOf(h)].map(([p, { mode, id }]) => [p, { mode, id }]));
      const tip = tipOf(h);
      const same = tree.size === treeOf(h).size && [...tree].every(([p, e]) => treeOf(h).get(p)?.id === e.id);
      if (same && !on.has('--allow-empty')) throw new Refused('nothing to commit', 1);
      moveHead(h, makeCommit(h.store, tip ? [tip] : [], tree, value.get('-m') ?? unknown('a commit with no -m')));
      return '';
    },
    'commit-tree'(args, cwd) {
      const { value, rest } = options('commit-tree', args, [], ['-p', '-m'], 1);
      const h = here(cwd);
      if (rest.join() !== 'HEAD^{tree}') unknown(`git commit-tree ${rest.join(' ')}`);
      return `${makeCommit(h.store, [rev(h, value.get('-p') as string)], treeOf(h), value.get('-m') as string)}\n`;
    },
    worktree([verb, ...args], cwd) {
      const h = here(cwd);
      const s = h.store;
      if (verb === 'list') {
        const { on } = options('worktree list', args, ['--porcelain', '-z']);
        if (!on.has('--porcelain')) unknown('git worktree list without --porcelain');
        const end = on.has('-z') ? '\0' : '\n';
        const record = (path: string, head: ReturnType<typeof headOf>, more: string[]) => [`worktree ${slashes(path)}`, `HEAD ${head.ref ? refId(s, head.ref) ?? '0'.repeat(40) : head.id}`, head.ref ? `branch ${head.ref}` : 'detached', ...more, ''].map(l => l + end).join('');
        return record(dirname(s.common), headOf(s.common), []) + linked(s).map(w => record(w.path, w.head, w.lock !== null ? [w.lock ? `locked ${w.lock}` : 'locked'] : w.gone ? ['prunable gitdir file points to non-existent location'] : [])).join('');
      }
      if (verb === 'add') {
        const { on, value, rest: [path, start = 'HEAD'] } = options('worktree add', args, ['-q', '--detach', '--no-track'], ['-b'], 2);
        const top = resolve(cwd, path);
        const made = value.get('-b');
        const id = rev(h, start);
        if (made && !on.has('--no-track') && (start.startsWith('refs/remotes/') || refId(s, `refs/remotes/${start}`))) unknown('a branch that tracks another');
        const ref = made ? `refs/heads/${made}` : on.has('--detach') ? null : s.refs.has(`refs/heads/${start}`) ? `refs/heads/${start}` : unknown(`git worktree add at ${start} with no branch`);
        if (made && s.refs.has(ref as string)) throw new Refused(`fatal: a branch named '${made}' already exists`, 255);
        if (ref && usedAt(s, ref)) throw new Refused(`fatal: '${start}' is already used by worktree at '${slashes(usedAt(s, ref) as string)}'`);
        if (existsSync(top) && readdirSync(top).length) unknown('git worktree add onto a folder that holds something');
        if (linked(s).some(w => w.path === top)) unknown('git worktree add where a gone worktree was');
        const name = basename(top).replace(/[^\p{L}\p{M}\p{N}@+._-]+/gu, '-');
        let admin = join(s.common, 'worktrees', name);
        for (let n = 1; present(admin); n += 1) admin = join(s.common, 'worktrees', `${name}${n}`);
        mkdirSync(admin, { recursive: true });
        mkdirSync(top, { recursive: true });
        if (made) s.refs.set(ref as string, id);
        writeFileSync(join(admin, 'HEAD'), ref ? `ref: ${ref}\n` : `${id}\n`);
        writeFileSync(join(admin, 'commondir'), '../..\n');
        writeFileSync(join(admin, 'gitdir'), `${slashes(join(top, '.git'))}\n`);
        writeFileSync(join(top, '.git'), `gitdir: ${slashes(admin)}\n`);
        s.indexes.delete(admin);
        writeTree({ store: s, top, admin }, new Map(), (s.commits.get(id) as Commit).tree);
        return '';
      }
      if (verb === 'lock') {
        const { value, rest } = options('worktree lock', args, [], ['--reason'], 1);
        const w = find(h, cwd, rest[0]);
        if (w.lock !== null) throw new Refused(`fatal: '${rest[0]}' is already locked${w.lock ? `, reason: ${w.lock}` : ''}`);
        const reason = value.get('--reason') ?? '';
        writeFileSync(join(w.admin, 'locked'), reason && `${reason}\n`);
        return '';
      }
      if (verb === 'unlock') {
        const w = find(h, cwd, options('worktree unlock', args, [], [], 1).rest[0]);
        if (w.lock === null) throw new Refused(`fatal: '${args[0]}' is not locked`);
        unlinkSync(join(w.admin, 'locked'));
        return '';
      }
      if (verb !== 'remove') unknown(`git worktree ${verb}`);
      const { on, rest: [path] } = options('worktree remove', args, ['--force'], [], 1);
      const w = find(h, cwd, path);
      if (w.lock !== null) throw new Refused(w.lock ? `fatal: cannot remove a locked working tree, lock reason: ${w.lock}\nuse 'remove -f -f' to override or unlock first` : "fatal: cannot remove a locked working tree;\nuse 'remove -f -f' to override or unlock first");
      if (present(w.path)) {
        if (w.gone) throw new Refused(`fatal: validation failed, cannot remove working tree: '${slashes(join(w.path, '.git'))}' does not exist`);
        const at = here(w.path);
        if (at.admin !== w.admin) unknown('removing a worktree whose .git file names another folder');
        if (present(join(w.admin, 'modules'))) unknown('removing a worktree with submodules');
        if (!on.has('--force') && status(at, { all: false, ignored: false }).length) throw new Refused(`fatal: '${path}' contains modified or untracked files, use --force to delete it`);
        rmSync(w.path, { recursive: true });
      }
      rmSync(w.admin, { recursive: true });
      s.indexes.delete(w.admin);
      return '';
    },
    branch(args, cwd) {
      const h = here(cwd);
      const { on, value, rest: [name, start = 'HEAD'], rest } = options('branch', args, ['-d', '-f', '--no-track'], ['--format'], 2);
      const { refs } = h.store;
      if ((on.has('-d') && rest.length > 1) || (value.has('--format') && (name || value.get('--format') !== '%(refname)'))) unknown(`git branch ${args.join(' ')}`);
      if (value.has('--format')) return [...refs.keys()].filter(r => r.startsWith('refs/heads/')).sort().map(r => `${r}\n`).join('');
      if (!name) unknown(`git branch ${args.join(' ')}`);
      const ref = `refs/heads/${name}`;
      if (!on.has('-d')) {
        if (on.has('-f') && usedAt(h.store, ref)) unknown('git branch -f on a branch that is checked out');
        if (start.includes('refs/remotes/') && !on.has('--no-track')) unknown('a branch that tracks another');
        if (refs.has(ref) && !on.has('-f')) throw new Refused(`fatal: a branch named '${name}' already exists`);
        refs.set(ref, rev(h, start));
        return '';
      }
      const tip = refs.get(ref);
      if (!tip) throw new Refused(`error: branch '${name}' not found`, 1);
      const at = usedAt(h.store, ref);
      if (at) throw new Refused(`error: cannot delete branch '${name}' used by worktree at '${slashes(at)}'`, 1);
      if (!closure(h.store, [rev(h, 'HEAD')]).has(tip)) throw new Refused(`error: the branch '${name}' is not fully merged`, 1);
      refs.delete(ref);
      if (readConfig(join(h.store.common, 'config')).some(([k]) => k.startsWith(`branch.${name}.`))) dropSection(join(h.store.common, 'config'), `branch.${name}`);
      return `Deleted branch ${name} (was ${tip.slice(0, 7)}).\n`;
    },
    checkout(args, cwd) {
      const h = here(cwd);
      const { on, value, rest: [name = 'HEAD'] } = options('checkout', args, ['-q', '--detach'], ['-b'], 1);
      const made = value.get('-b');
      const id = rev(h, name);
      const ref = on.has('--detach') ? null : `refs/heads/${made ?? name}`;
      if (!made && ref && (!h.store.refs.has(ref) || usedAt(h.store, ref))) unknown(`git checkout ${name}, which is no free branch`);
      writeTree(h, treeOf(h), (h.store.commits.get(id) as Commit).tree);
      if (made) h.store.refs.set(ref as string, id);
      writeFileSync(join(h.admin, 'HEAD'), ref ? `ref: ${ref}\n` : `${id}\n`);
      return '';
    },
    log(args, cwd) {
      if (args.join(' ') !== '-1 --format=%s') unknown(`git log ${args.join(' ')}`);
      const h = here(cwd);
      return `${h.store.commits.get(tipOf(h) ?? '')?.subject}\n`;
    },
    reset(args, cwd) {
      const h = here(cwd);
      const { on, rest: [name = 'HEAD'] } = options('reset', args, ['-q', '--hard'], [], 1);
      if (!on.has('--hard')) unknown('git reset without --hard');
      const id = rev(h, name);
      moveHead(h, id);
      // An empty id matches no blob, so every file is written again, edited or not.
      const stale: Tree = new Map([...indexOf(h)].map(([p]) => [p, { mode: '', id: '' }]));
      writeTree(h, stale, (h.store.commits.get(id) as Commit).tree);
      return '';
    },
    stash(args, cwd) {
      const h = here(cwd);
      if (args[0] === 'list') {
        const { value } = options('stash list', args.slice(1), ['-z'], ['--format']);
        if (value.get('--format') !== '%gd%x1f%gs' || !args.includes('-z')) unknown(`git stash ${args.join(' ')}`);
        return h.store.stashes.map((s, i) => `stash@{${i}}\x1f${s.subject}\0`).join('');
      }
      const { value, rest } = options('stash', args, ['-q'], ['-m'], 1);
      if (rest.length && rest.join() !== 'push') unknown(`git stash ${args.join(' ')}`);
      if (!status(h, { all: false, ignored: false }).some(l => !l.startsWith('??'))) unknown('a stash with nothing to stash');
      const tip = tipOf(h) as string;
      const on = headOf(h.admin).ref?.replace('refs/heads/', '') ?? '(no branch)';
      const subject = value.has('-m') ? `On ${on}: ${value.get('-m')}` : `WIP on ${on}: ${tip.slice(0, 7)} ${h.store.commits.get(tip)?.subject}`;
      h.store.stashes.unshift({ commit: makeCommit(h.store, [tip], treeOf(h), subject), subject });
      return commands.reset(['-q', '--hard'], cwd, []);
    },
    tag(args, cwd) {
      const h = here(cwd);
      const { on, value, rest: [name, at = 'HEAD'] } = options('tag', args, ['-a'], ['-m'], 2);
      if (!name || h.store.refs.has(`refs/tags/${name}`) || on.has('-a') !== value.has('-m')) unknown(`git tag ${args.join(' ')}`);
      const commit = rev(h, at);
      const id = on.has('-a') ? sha('tag', h.store.common, name) : commit;
      if (on.has('-a')) h.store.tags.set(id, commit);
      h.store.refs.set(`refs/tags/${name}`, id);
      return '';
    },
    'ls-remote'(args) {
      const { on, rest: [url, ref] } = options('ls-remote', args, ['--tags'], [], 2);
      if (on.has('--tags') ? ref : !/^refs\/[\w./-]+$/.test(ref ?? '')) unknown(`git ls-remote ${args.join(' ')}`);
      const s = remoteAt(url);
      // A ref is matched by its end, so refs/heads/main names refs/heads/a/refs/heads/main too.
      return everyRef(s).filter(([r]) => (on.has('--tags') ? r.startsWith('refs/tags/') : r === ref || r.endsWith(`/${ref}`)))
        .map(([r, id]) => `${id}\t${r}\n${on.has('--tags') && s.tags.has(id) ? `${s.tags.get(id)}\t${r}^{}\n` : ''}`).join('');
    },
    /** A clone is on disk alone, its head included, so it can be moved. rev-parse is the one command that reads it. */
    clone(args, cwd) {
      const { on, value, rest: [url, path] } = options('clone', args, ['--quiet', '--single-branch', '--'], ['--depth', '--branch', '-c'], 2);
      const settings = args.filter((_, i) => args[i - 1] === '-c');
      if (!path || !value.has('--branch') || on.has('--single-branch') === value.has('--depth') || ![undefined, '1'].includes(value.get('--depth')) || settings.join() !== 'core.autocrlf=false,core.eol=lf') unknown(`git clone ${args.join(' ')}`);
      const s = remoteAt(url);
      const name = value.get('--branch') as string;
      const top = resolve(cwd, path);
      if (present(top)) unknown('git clone onto a path that is there');
      // A branch wins over a tag of the same name.
      const branch = s.refs.get(`refs/heads/${name}`);
      const tag = s.refs.get(`refs/tags/${name}`);
      const id = branch ?? s.tags.get(tag ?? '') ?? tag;
      if (!id) throw new Refused(`fatal: Remote branch ${name} not found in upstream origin`);
      const admin = join(top, '.git');
      for (const [p, e] of (s.commits.get(id) as Commit).tree) {
        mkdirSync(dirname(join(top, p)), { recursive: true });
        writeFileSync(join(top, p), s.blobs.get(e.id) as Buffer);
      }
      mkdirSync(dirname(join(admin, 'refs', 'heads', name)), { recursive: true });
      if (branch) writeFileSync(join(admin, 'refs', 'heads', name), `${id}\n`);
      writeFileSync(join(admin, 'HEAD'), branch ? `ref: refs/heads/${name}\n` : `${id}\n`);
      if (value.has('--depth')) writeFileSync(join(admin, 'shallow'), `${id}\n`);
      return '';
    },
    'rev-parse'(args, cwd) {
      const admin = join(cwd, '.git');
      const text = args.join(' ');
      if (text === '--is-inside-work-tree') {
        if (/[\\/]\.git(?:[\\/]|$)/.test(resolve(cwd))) unknown(`git rev-parse ${text} in a git folder`);
        here(cwd);
        return 'true\n';
      }
      if (text === '--is-shallow-repository' && present(join(admin, 'HEAD'))) return `${present(join(admin, 'shallow'))}\n`;
      if (text === '--verify HEAD' && !stores.has(admin) && present(join(admin, 'HEAD')) && lstatSync(admin).isDirectory()) {
        const { ref, id } = headOf(admin);
        if (id && !HEX.test(id)) unknown(`a HEAD file that holds ${id}`);
        return `${id ?? firstLine(join(admin, ref as string))}\n`;
      }
      const { value, rest: [name] } = options('rev-parse', args, ['--verify', '--end-of-options'], ['--short'], 1);
      if (!name) unknown(`git rev-parse ${args.join(' ')}`);
      const id = rev(here(cwd), name);
      return `${value.has('--short') ? id.slice(0, Number(value.get('--short'))) : id}\n`;
    },
    'rev-list'(args, cwd) {
      const h = here(cwd);
      const { refs, commits } = h.store;
      const want: string[] = [];
      const less: string[] = [];
      let not = false;
      let max = Infinity;
      let exclude: string | null = null;
      for (const a of args) {
        const take = (prefix: string, glob = '*') => {
          const re = new RegExp(`^${prefix}${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`);
          (not ? less : want).push(...[...refs].filter(([r]) => re.test(r) && r !== `${prefix}${exclude}`).map(([, id]) => id));
          exclude = null;
        };
        if (a === '--not') not = !not;
        else if (a === '--end-of-options') continue;
        else if (a.startsWith('--max-count=')) max = Number(a.slice(12));
        else if (/^--(?:exclude=.*\*|branches=[^*]*$)/.test(a)) unknown(`git rev-list ${a}`);
        else if (a.startsWith('--exclude=')) exclude = a.slice(10);
        else if (a === '--remotes') take('refs/remotes/');
        else if (a === '--branches') take('refs/heads/');
        else if (a.startsWith('--branches=')) take('refs/heads/', a.slice(11));
        else if (a.startsWith('-')) unknown(`git rev-list ${a}`);
        else (not ? less : want).push(rev(h, a));
      }
      const held = closure(h.store, less);
      // In no order that stands for git's: the cleaner counts them.
      return [...closure(h.store, want)].filter(id => !held.has(id)).slice(0, max).map(id => `${id}\n`).join('');
    },
    'for-each-ref'(args, cwd) {
      const { store } = here(cwd);
      const { value, rest: [pattern] } = options('for-each-ref', args, [], ['--format'], 1);
      const format = value.get('--format') ?? '';
      if (!pattern || !format || /%(?!\((?:refname|objectname|symref)\))/.test(format)) unknown(`git for-each-ref ${args.join(' ')}`);
      const re = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}(?:/|$)`);
      return everyRef(store).filter(([r]) => re.test(r)).map(([r, id]) => `${format.replace('%(refname)', r).replace('%(objectname)', id).replace('%(symref)', store.symrefs.get(r) ?? '')}\n`).join('');
    },
    'update-ref'(args, cwd) {
      const h = here(cwd);
      const { on, rest: [ref, at] } = options('update-ref', args, ['--no-deref', '-d'], [], 2);
      if (!on.has('-d')) h.store.refs.set(ref, rev(h, at));
      else {
        const now = h.store.refs.get(ref);
        if (now !== at) throw new Refused(`error: cannot lock ref '${ref}': ${now ? `is at ${now} but expected ${at}` : `unable to resolve reference '${ref}'`}`, 1);
        h.store.refs.delete(ref);
      }
      return '';
    },
    'symbolic-ref'(args, cwd) {
      const [from, to] = options('symbolic-ref', args, [], [], 2).rest;
      if (!to) unknown(`git symbolic-ref ${args.join(' ')}`);
      here(cwd).store.symrefs.set(from, to);
      return '';
    },
    'update-index'(args, cwd) {
      const { on, rest } = options('update-index', args, ['--skip-worktree', '--assume-unchanged'], [], Infinity);
      if (on.size !== 1) unknown(`git update-index ${args.join(' ')}`);
      const index = indexOf(here(cwd));
      for (const p of rest) index.set(p, { ...(index.get(p) ?? unknown(`an index entry for ${p}`)), tag: on.has('--skip-worktree') ? 'S' : 'h' });
      return '';
    },
    'ls-files'(args, cwd) {
      const { on } = options('ls-files', args, ['--stage', '-v', '-z']);
      return [...indexOf(here(cwd))].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, e]) => `${on.has('-v') ? `${e.tag} ` : ''}${on.has('--stage') ? `${e.mode} ${e.id} 0\t` : ''}${p}${on.has('-z') ? '\0' : '\n'}`).join('');
    },
    status(args, cwd) {
      const { on, value } = options('status', args, ['--porcelain=v1', '-z', '--ignored', '--no-renames'], ['--untracked-files', '--ignore-submodules']);
      if (!on.has('--porcelain=v1') || !on.has('-z')) unknown(`git status ${args.join(' ')}`);
      if (!['all', 'normal', undefined].includes(value.get('--untracked-files')) || !['none', undefined].includes(value.get('--ignore-submodules'))) unknown(`git status ${args.join(' ')}`);
      return status(here(cwd), { all: value.get('--untracked-files') === 'all', ignored: on.has('--ignored') }).map(l => `${l}\0`).join('');
    },
    config(args, cwd, pairs) {
      const h = here(cwd);
      const shared = join(h.store.common, 'config');
      const own = join(h.admin, 'config.worktree');
      const text = args.join(' ');
      if (text === '--show-scope --list --name-only') {
        const local = readConfig(shared);
        if (local.some(([k]) => k.startsWith('include'))) unknown('a config that includes another');
        if (local.some(([k, v]) => k === 'extensions.worktreeconfig' && v !== 'true')) unknown('extensions.worktreeConfig set to anything but true');
        const both: [string, [string, string][]][] = [['local', local], ['worktree', local.some(([k, v]) => k === 'extensions.worktreeconfig' && v === 'true') ? readConfig(own) : []]];
        return [...both.flatMap(([scope, list]) => list.map(([k]) => `${scope}\t${k}\n`)), ...pairs.map(p => `command\t${p.split('=')[0].toLowerCase()}\n`)].join('');
      }
      if (args[0] === '--file' && args.slice(2).join(' ') === '--no-includes --list -z') return readConfig(args[1]).map(([k, v]) => `${k}\n${v}\0`).join('');
      if (args[0] === '--get-regexp' && args.length === 2) {
        if (readConfig(shared).some(([k]) => new RegExp(args[1]).test(k))) unknown('git config --get-regexp with a match');
        throw new Refused('', 1);
      }
      if (text.startsWith('--local --remove-section ') && args.length === 3) dropSection(shared, args[2]);
      else if (args[0] === '--worktree' && args.length === 3) setConfig(own, args[1], args[2]);
      else if (args.length === 2 && !args[0].startsWith('-')) setConfig(shared, args[0], args[1]);
      else unknown(`git config ${text}`);
      return '';
    },
  };

  /** Stands in for spawnSync. It answers for git alone. `lost` is the first thing it had no model of. */
  function spawn(file: string, all: readonly string[] = [], opts: { cwd?: any; env?: any } = {}): any {
    try {
      if (!/^git(?:\.exe)?$/i.test(basename(file))) unknown(`the program ${basename(file)}`);
      if (opts.env?.GIT_CONFIG_SYSTEM && !opts.env.GIT_CONFIG_NOSYSTEM) unknown('a system config file');
      for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS']) if (opts.env?.[k]) unknown(`${k} in the environment`);
      if (opts.env?.GIT_CONFIG_GLOBAL) for (const [k] of readConfig(opts.env.GIT_CONFIG_GLOBAL)) if (!/^(?:maintenance|gc)\./.test(k)) unknown(`${k} in the global config`);
      const args = [...all];
      const pairs: string[] = [];
      let cwd = String(opts.cwd ?? process.cwd());
      for (;;) {
        if (args[0] === '--no-optional-locks') args.shift();
        else if (args[0] === '-c') pairs.push(args.splice(0, 2)[1]);
        else if (args[0] === '-C') cwd = resolve(cwd, args.splice(0, 2)[1]);
        else if (args[0] === '--git-dir') {
          const admin = resolve(cwd, args.splice(0, 2)[1]);
          if (basename(admin) !== '.git' || args.at(0) !== 'rev-parse') unknown(`git --git-dir ${admin} ${args.join(' ')}`);
          if (!present(join(admin, 'HEAD'))) throw new Refused(`fatal: not a git repository: '${slashes(admin)}'`);
          cwd = dirname(admin);
        }
        else break;
      }
      for (const p of pairs) if (!PINS.test(p)) unknown(`git -c ${p}`);
      const command = Object.hasOwn(commands, args[0]) ? commands[args[0]] : unknown(`git ${args[0]}`);
      if (!statSync(cwd, { throwIfNoEntry: false })?.isDirectory()) throw new Refused(`fatal: cannot change to '${cwd}': No such file or directory`);
      return { status: 0, signal: null, stdout: command(args.slice(1), cwd, pairs), stderr: '' };
    } catch (e) {
      if (e instanceof Refused) return { status: e.status, signal: null, stdout: '', stderr: e.message && `${e.message}\n` };
      spawn.lost ??= e;
      throw e;
    }
  }
  spawn.lost = null as unknown;
  return spawn;
}
