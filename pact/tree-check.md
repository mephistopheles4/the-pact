# The tree check

What a session runs around a lens or a `scout` pass on a harness that can't
hold an agent to its tools. `review.md`, beside this file, says when.

- **The tree check,** where the harness can't hold an agent to its tools (Codex
  today), around each lens and each `scout` pass. It only detects a change: it
  keeps no copy and puts nothing back. Before the pass, run this one command
  exactly as printed, putting only the work tree's top folder in its place: don't
  cut the script out, pipe it or edit it. It starts from your home folder, so no
  program or version pin in the tree picks the `node` that runs it. It covers
  every file, ignored ones too, and git's hooks, `info`, `HEAD`, this work
  tree's own refs, its branch and that branch's config, each config key that
  makes git run a program, index entries and half-done merges and rebases.
  Other work trees of the checkout change the rest of git's config and refs, so
  those go in a separate shared record.

  ```sh
  cd ~
  node -e '
  const fs = require(`fs`), path = require(`path`);
  process.chdir(process.argv.at(-1));
  const sha = data => require(`crypto`).createHash(`sha256`).update(data).digest(`hex`);
  // A name that is not text reads back as another name, so it fails the run.
  const named = name => { if (name.includes(`\uFFFD`)) throw new Error(`a name that is not text`); return name; };
  const walk = (file, name) => {
    const s = fs.lstatSync(file);
    const id = JSON.stringify(name);
    if (s.isSymbolicLink()) return `${id} link ${JSON.stringify(named(fs.readlinkSync(file)))}\n`;
    if (s.isDirectory()) return `${id} dir ${s.mode}\n` + fs.readdirSync(file).sort().map(n => walk(path.join(file, named(n)), `${name}/${n}`)).join(``);
    return `${id} ${s.mode} ${s.isFile() ? sha(fs.readFileSync(file)) : `other`}\n`;
  };
  const record = [], others = [];
  const say = (text, name, to = record) => { to.push(`${sha(text)} ${JSON.stringify(name)}`); console.log(to.at(-1)); };
  const line = (file, name, to) => { if (fs.lstatSync(file, { throwIfNoEntry: false })) say(walk(file, name), name, to); };
  let own = `.git`;
  const dot = fs.lstatSync(own);
  if (!dot.isDirectory()) line(own, `.git`);
  if (dot.isFile()) own = path.resolve(fs.readFileSync(own, `utf8`).replace(`gitdir:`, ``).trim());
  const pointer = path.join(own, `commondir`);
  const shared = fs.existsSync(pointer) ? path.resolve(own, fs.readFileSync(pointer, `utf8`).trim()) : own;
  for (const n of [`HEAD`, `commondir`, `config.worktree`, `ORIG_HEAD`, `MERGE_HEAD`, `CHERRY_PICK_HEAD`, `REVERT_HEAD`, `rebase-merge`, `rebase-apply`, `sequencer`]) line(path.join(own, n), `git:${n}`);
  if (own !== shared) for (const n of [`refs`, `reftable`]) line(path.join(own, n), `git:own ${n}`);
  else for (const n of [`refs/worktree`, `refs/bisect`, `refs/rewritten`]) line(path.join(own, n), `git:own ${n}`);
  for (const n of [`hooks`, `info`]) line(path.join(shared, n), `git:${n}`);
  // Other work trees of this checkout change these too, so a change here is reported, not counted.
  for (const n of [`config`, `refs`, `reftable`, `packed-refs`, `logs/refs/stash`]) line(path.join(shared, n), `shared:${n}`, others);
  for (const n of fs.readdirSync(`.`).sort()) if (n !== `.git`) line(named(n), n);
  // git runs from a folder the tree has no part in, so no program left there stands in for it,
  // and fetches nothing: a fetch runs programs the config names.
  const env = { ...process.env, GIT_NO_LAZY_FETCH: `1`, GIT_ALLOW_PROTOCOL: `none` };
  const git = (...args) => {
    const r = require(`child_process`).spawnSync(`git`, [`-C`, process.cwd(), `-c`, `core.fsmonitor=false`, ...args], { cwd: process.env.SystemRoot || `/`, env, maxBuffer: 1 << 29 });
    // Git can leave entries out, say so and still succeed.
    if (r.status !== 0 || r.stderr.length) throw new Error(`git: ${r.stderr}`);
    return r.stdout;
  };
  // From the shared config: each key that makes git run a program, and the keys of this branch.
  const keys = git(`config`, `--file`, path.join(shared, `config`), `--includes`, `--null`, `--list`).toString().split(`\0`);
  const runs = /^(core\.(hookspath|fsmonitor|sshcommand|pager|editor|askpass|gitproxy|alternaterefscommand)|sequence\.editor|uploadpack\.packobjectshook|diff\.external|(alias|include|includeif|filter|credential|gpg|pager|difftool|mergetool)\..*|diff\..+\.(textconv|command)|merge\..+\.driver|remote\..+\.(uploadpack|receivepack))$/i;
  say(keys.filter(k => runs.test(k.split(`\n`)[0])).join(`\0`), `git:config that runs programs`);
  const branch = git(`branch`, `--show-current`).toString().trim(), ref = `refs/heads/${branch}`;
  if (branch) say([...git(`for-each-ref`, `--format=%(refname) %(objectname)`, ref).toString().split(`\n`).filter(l => l.startsWith(`${ref} `)), ...keys.filter(k => k.startsWith(`branch.${branch}.`))].join(`\0`), `git:this branch`);
  line(path.resolve(git(`rev-parse`, `--git-path`, `hooks`).toString().trim()), `git:hooks in use`);
  say(git(`ls-files`, `--stage`, `-v`, `--sparse`), `git:index`);
  console.log(sha(others.join(`\n`)), `shared record`);
  console.log(sha(record.join(`\n`)), `whole record`);
  ' "<top folder>"
  ```

  After the pass, stop any process the agent left running, run the same command
  again before any other git, and compare the last line, `<hash> whole record`,
  alone: the same means no change. On any difference, or if a run fails: stop
  there, run no git in that tree, change nothing, count the pass inconclusive,
  and report to me which lines differ. If only the `<hash> shared record` line
  differs, the pass stands: report which `shared:` lines differ, in one line.
