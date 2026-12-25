// The pact's commands as skills, linked into a harness's skills folder
// (PACT-105): C19, and C17 and C18 as they hold for a link. Codex's known
// description is the harness here, in a throwaway home.
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { WIN, applyBound, applyBoundInProcess, commitAll, home, installInProcess, makeRepo, passed, refused, sharedRepo } from './install-harness.mts';
import { REPO } from './text.mts';

const at = (h, rel) => join(h, ...rel.split('/'));
const read = (h, rel) => readFileSync(at(h, rel), 'utf8');
const record = h => JSON.parse(read(h, '.pact/install.json'));
const put = (h, rel, text) => {
  mkdirSync(dirname(at(h, rel)), { recursive: true });
  writeFileSync(at(h, rel), text);
};
const config = (h, commandsOff, install_ = ['codex']) => put(h, '.pact/config.json', `${JSON.stringify({ schema: 1, ...(commandsOff === undefined ? {} : { commandsOff }), harnesses: { install: install_ } })}\n`);
const kind = (h, rel) => {
  try {
    const st = lstatSync(at(h, rel));
    return st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'folder' : 'file';
  } catch (e) {
    if (e.code === 'ENOENT') return 'absent';
    throw e;
  }
};
const pointsAt = (h, rel, to) => assert.equal(realpathSync.native(at(h, rel)), realpathSync.native(at(h, to)), rel);
const codexHome = t => {
  const h = home(t);
  mkdirSync(at(h, '.codex'));
  return h;
};
const SKILLS = '.agents/skills';
const links = h => (record(h).links ?? []).map(l => [l.harness, l.path, l.target]).sort();

// #PACT-141 C2
test('C19: one apply links each skill and records the link; a command turned off and a harness taken out lose only their own links', async t => {
  const repo = sharedRepo();
  const h = codexHome(t);
  config(h, []);
  put(h, `${SKILLS}/mine/SKILL.md`, 'mine\n');
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^ {2}link \.agents\/skills\/pact-finis -> \.pact\/skills\/pact-finis\r?$/m, dry.out);
  assert.equal(kind(h, `${SKILLS}/pact-finis`), 'absent', 'a dry run writes nothing');
  passed(applyBound(repo, h));
  for (const n of ['pact-finis', 'pact-scry', 'pact-scriptorium']) {
    assert.equal(kind(h, `${SKILLS}/${n}`), 'link', n);
    pointsAt(h, `${SKILLS}/${n}`, `.pact/skills/${n}`);
  }
  assert.deepEqual(links(h), ['augur', 'banish', 'chronicle', 'decipher', 'finis', 'help', 'inscribe', 'scriptorium', 'scry', 'trace', 'winnow'].map(n => ['codex', `${SKILLS}/pact-${n}`, `.pact/skills/pact-${n}`]));
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  rmSync(at(h, `${SKILLS}/pact-finis`), { recursive: true });
  const gone = await installInProcess(repo, h);
  passed(gone);
  assert.match(gone.stdout, /^ {2}link \.agents\/skills\/pact-finis -> \.pact\/skills\/pact-finis\r?$/m, gone.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(kind(h, `${SKILLS}/pact-finis`), 'link', 'a recorded link that is gone is made again');

  config(h, ['scry']);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual([kind(h, `${SKILLS}/pact-finis`), kind(h, `${SKILLS}/pact-scry`)], ['link', 'absent']);
  const manifests = readdirSync(at(h, '.pact/backups')).sort().map(b => JSON.parse(read(h, `.pact/backups/${b}/manifest.json`)));
  assert.deepEqual(manifests.at(-1).entries.find(e => e.path === `${SKILLS}/pact-scry`), { path: `${SKILLS}/pact-scry`, harness: 'codex', was: 'link', target: '.pact/skills/pact-scry' });

  config(h, [], []);
  passed(await applyBoundInProcess(repo, h));
  assert.deepEqual(readdirSync(at(h, SKILLS)), ['mine'], 'only the recorded links went');
  assert.equal(read(h, `${SKILLS}/mine/SKILL.md`), 'mine\n');
  assert.deepEqual(links(h), []);
});

// #PACT-141 C2
test('C18: a skill folder the record does not list is yours and left as is; a recorded link replaced since the install is drift', async t => {
  const repo = sharedRepo();
  const h = codexHome(t);
  config(h, []);
  put(h, `${SKILLS}/pact-scry/SKILL.md`, 'mine\n');
  const first = await applyBoundInProcess(repo, h);
  passed(first);
  assert.match(first.stdout, /^Yours, left as is: 1\r?\n {2}\.agents\/skills\/pact-scry\r?$/m, first.out);
  assert.equal(read(h, `${SKILLS}/pact-scry/SKILL.md`), 'mine\n');
  assert.ok(!links(h).some(l => l[1] === `${SKILLS}/pact-scry`));

  rmSync(at(h, `${SKILLS}/pact-finis`), { recursive: true });
  put(h, `${SKILLS}/pact-finis/SKILL.md`, 'mine now\n');
  const r = await applyBoundInProcess(repo, h);
  refused(r, /installed files or settings entries changed/);
  assert.match(r.stdout, /^ {2}\.agents\/skills\/pact-finis \(the pact's skill link changed since the install\)\r?$/m, r.out);
  assert.equal(read(h, `${SKILLS}/pact-finis/SKILL.md`), 'mine now\n');
  // Turned off, the replaced link is still reported, and still left.
  config(h, ['finis']);
  const off = await applyBoundInProcess(repo, h);
  refused(off, /installed files or settings entries changed/);
  assert.match(off.stdout, /^ {2}\.agents\/skills\/pact-finis \(the pact's skill link changed since the install\)\r?$/m, off.out);
  assert.equal(read(h, `${SKILLS}/pact-finis/SKILL.md`), 'mine now\n');
});

// #PACT-141 C2
test('bad case: a record link the install may not act on is warned about and skipped, links in another shape refuse, and so does a skills folder that is a link', async t => {
  const repo = sharedRepo();
  const h = codexHome(t);
  config(h, []);
  passed(await applyBoundInProcess(repo, h));
  const kept = record(h);
  const planted = [
    { harness: 'codex', path: `${SKILLS}/../planted`, target: '.pact/skills/planted' },
    { harness: 'codex', path: `${SKILLS}/other`, target: '.pact/config.json' },
  ];
  put(h, '.pact/install.json', JSON.stringify({ ...kept, links: [...kept.links, ...planted] }));
  const r = await installInProcess(repo, h);
  passed(r);
  assert.match(r.stdout, /^WARN: path outside its harness's folders in the install record, skipped: \.agents\/skills\/\.\.\/planted\r?$/m, r.out);
  assert.match(r.stdout, /^WARN: unsafe path in the install record, skipped: \.agents\/skills\/other\r?$/m, r.out);
  assert.doesNotMatch(r.stdout, /unlink/, r.out);

  put(h, '.pact/install.json', JSON.stringify({ ...kept, links: [{ harness: 'codex', path: `${SKILLS}/pact-finis` }] }));
  refused(await installInProcess(repo, h), /links are not a list of skill links/);

  const behind = codexHome(t);
  config(behind, []);
  mkdirSync(at(behind, '.agents/elsewhere'), { recursive: true });
  symlinkSync(at(behind, '.agents/elsewhere'), at(behind, SKILLS), 'junction');
  refused(await installInProcess(repo, behind), /path through a link for a skill folder/);
  assert.deepEqual(readdirSync(at(behind, '.agents/elsewhere')), []);
});

/** A repo whose installer function opening with `head` runs `first` before its own body. */
const planted = (t, head, first) => makeRepo(t, root => {
  const p = join(root, 'gates', 'install-io.mts');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split(head).length, 2);
  writeFileSync(p, s.replace(head, `${head}\n  ${first}`));
});
const MAKE = 'export function makeLink(target, path) {';
const FAIL = "throw Object.assign(new Error('planted'), { code: 'EPERM' });";
const MISMATCHES = /^\d+ mismatch\(es\)\./m;
// The install's trial link, in its work folder, is left to succeed.
const OWN = "!path.includes('link-probe')";

/** A repo whose one function that makes a link fails first, where `when` holds. */
const noLinks = (t, when) => planted(t, MAKE, `if (${when}) ${FAIL}`);

// #PACT-141 C2
test('bad case: an apply that leaves a skill link unmade, or a removed one standing, reports a mismatch', async t => {
  const unmade = planted(t, MAKE, `if (${OWN}) return;`);
  const h = codexHome(t);
  config(h, []);
  const r = await applyBoundInProcess(unmade, h);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^MISMATCH \.agents\/skills\/pact-finis \(the skill link is not there\)\r?$/m, r.out);
  assert.match(r.stdout, MISMATCHES, r.out);

  const standing = planted(t, 'export function removeLink(p) {', 'return;');
  const kept = codexHome(t);
  config(kept, []);
  passed(await applyBoundInProcess(standing, kept));
  config(kept, ['finis']);
  const off = await applyBoundInProcess(standing, kept);
  assert.equal(off.code, 1, off.out);
  assert.match(off.stdout, /^MISMATCH \.agents\/skills\/pact-finis \(should be unlinked\)\r?$/m, off.out);
  assert.match(off.stdout, MISMATCHES, off.out);
});

// #PACT-398 C2: the check of deleted files skips a path behind a new link, and still reports one left standing.
test('bad case: an apply that leaves a deleted file standing reports a mismatch', async t => {
  const repo = makeRepo(t, root => {
    const p = join(root, 'gates', 'install-io.mts');
    const s = readFileSync(p, 'utf8');
    const line = 'export const removeFile = p => unlinkSync(p);';
    assert.equal(s.split(line).length, 2);
    writeFileSync(p, s.replace(line, "export const removeFile = p => (/pact-finis[\\\\/]SKILL\\.md$/.test(p) ? undefined : unlinkSync(p));"));
  });
  const h = codexHome(t);
  config(h, []);
  passed(await applyBoundInProcess(repo, h));
  config(h, ['finis']);
  const r = await applyBoundInProcess(repo, h);
  assert.equal(r.code, 1, r.out);
  assert.match(r.stdout, /^MISMATCH \.pact\/skills\/pact-finis\/SKILL\.md \(should be deleted\)\r?$/m, r.out);
  assert.match(r.stdout, MISMATCHES, r.out);
});

// #PACT-141 C2
test('bad case: a link that fails after something came to be at its path is not copied over', async t => {
  const repo = planted(t, MAKE, `if (${OWN}) { mkdirSync(path, { recursive: true }); ${FAIL} }`);
  const h = codexHome(t);
  config(h, []);
  const r = await applyBoundInProcess(repo, h);
  refused(r, /^REFUSED: the install failed while it ran\. /m);
  assert.doesNotMatch(r.stdout, /^copied /m, r.out);
  assert.ok(!existsSync(at(h, `${SKILLS}/pact-finis/SKILL.md`)));
});

// #PACT-141 C2
test('C19: a link that fails only at its own place is copied by the apply, which says so', async t => {
  const repo = noLinks(t, OWN);
  const h = codexHome(t);
  config(h, []);
  const r = await applyBoundInProcess(repo, h);
  passed(r);
  assert.match(r.stdout, /^copied \.agents\/skills\/pact-finis: a link could not be made\r?$/m, r.out);
  assert.equal(read(h, `${SKILLS}/pact-finis/SKILL.md`), read(h, '.pact/skills/pact-finis/SKILL.md'));
  assert.deepEqual(links(h), []);
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// #PACT-141 C2
test('C19: where a link cannot be made, the dry run says so and the install copies the folder; the copy comes out again', async t => {
  const repo = noLinks(t, 'true');
  const h = codexHome(t);
  config(h, []);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.match(dry.stdout, /^WARN: a skill link cannot be made on this machine, so each new skill folder is copied instead\.\r?$/m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(kind(h, `${SKILLS}/pact-finis`), 'folder');
  assert.equal(read(h, `${SKILLS}/pact-finis/SKILL.md`), read(h, '.pact/skills/pact-finis/SKILL.md'));
  assert.ok(record(h).files.some(f => f.path === `${SKILLS}/pact-finis/agents/openai.yaml` && f.harness === 'codex'));
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
  config(h, [], []);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(kind(h, `${SKILLS}/pact-finis`), 'absent', 'no empty folder is left');
});

/** A repo whose Antigravity takes copies on every system, as the pact's did before PACT-398. */
const copying = root => {
  const p = join(root, 'harnesses', 'known.json');
  const s = readFileSync(p, 'utf8');
  assert.equal(s.split('"skill-copies-posix"').length, 2);
  writeFileSync(p, s.replace('"skill-copies-posix"', '"skill-copies"'));
};
/** The install as it runs on Windows, as far as which skill folders become links goes. */
const asWindows = root => {
  const p = join(root, 'gates', 'install-run.mts');
  const s = readFileSync(p, 'utf8');
  const call = 'filesPart.skillsWanted(taken, on, process.platform)';
  assert.equal(s.split(call).length, 2);
  writeFileSync(p, s.replace(call, "filesPart.skillsWanted(taken, on, 'win32')"));
};
const AG_SKILLS = '.gemini/config/skills';
const bothHome = t => {
  const h = codexHome(t);
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  config(h, [], ['codex', 'antigravity']);
  return h;
};

// #PACT-398 C1: agy 1.6.2 fixed linked skill folders on Windows; no one has seen it on macOS or Linux, so those keep copies.
test('PACT-398: Antigravity gets links on Windows and copies elsewhere', async t => {
  const h = bothHome(t);
  passed(await applyBoundInProcess(sharedRepo(), h));
  assert.equal(kind(h, `${AG_SKILLS}/pact-finis`), WIN ? 'link' : 'folder');
  assert.equal(read(h, `${AG_SKILLS}/pact-finis/SKILL.md`), read(h, '.pact/skills/pact-finis/SKILL.md'));
});

// #PACT-398 C2, C3, C5. The older pact here is today's installer with the old capability; the log has a run of the real one.
test('PACT-398: the next install swaps an unchanged copied skill for a link, keeps the backup of its files, and an older pact keeps the link', async t => {
  const old = makeRepo(t, copying);
  const repo = makeRepo(t, asWindows);
  const h = bothHome(t);
  passed(await applyBoundInProcess(old, h, { fresh: true }));
  const one = `${AG_SKILLS}/pact-finis`;
  assert.equal(kind(h, one), 'folder', 'control: the older pact copied it');
  // A folder that holds something of the owner's stays a copy, an empty folder included.
  put(h, `${AG_SKILLS}/pact-scry/notes.md`, 'mine\n');
  mkdirSync(at(h, `${AG_SKILLS}/pact-help/mine`));
  const r = await applyBoundInProcess(repo, h, { fresh: true });
  passed(r);
  assert.match(r.stdout, /^linked \.gemini\/config\/skills\/pact-finis -> \.pact\/skills\/pact-finis\r?$/m, r.out);
  assert.doesNotMatch(r.stdout, /^MISMATCH/m, r.out);
  assert.doesNotMatch(r.stdout, /^(?:linked|copied) \.gemini\/config\/skills\/pact-(?:scry|help)\b/m, r.out);
  assert.equal(kind(h, one), 'link');
  pointsAt(h, one, '.pact/skills/pact-finis');
  assert.ok(existsSync(at(h, '.pact/skills/pact-finis/SKILL.md')), 'nothing was deleted through the link');
  assert.deepEqual([kind(h, `${AG_SKILLS}/pact-scry`), kind(h, `${AG_SKILLS}/pact-help`)], ['folder', 'folder']);
  assert.equal(read(h, `${AG_SKILLS}/pact-scry/notes.md`), 'mine\n');
  assert.ok(!record(h).files.some(f => f.path.startsWith(`${one}/`)), 'the record lists the link, not the files');
  assert.ok(links(h).some(l => l[0] === 'antigravity' && l[1] === one));
  const last = readdirSync(at(h, '.pact/backups')).sort().at(-1);
  const entries = JSON.parse(read(h, `.pact/backups/${last}/manifest.json`)).entries;
  assert.equal(entries.find(e => e.path === `${one}/SKILL.md`).was, 'file');
  assert.ok(!entries.some(e => e.path === one), 'the folder was there, so it is not listed as absent');
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);

  const back = await applyBoundInProcess(old, h, { fresh: true });
  passed(back);
  assert.doesNotMatch(back.stdout, /^MISMATCH/m, back.out);
  assert.equal(kind(h, one), 'link', 'the older pact leaves the link in place');
  assert.equal(read(h, `${one}/SKILL.md`), read(h, '.pact/skills/pact-finis/SKILL.md'));
});

// #PACT-398 C3
test('PACT-398, bad case: a copied skill you changed is drift, and stays as it is', async t => {
  const h = bothHome(t);
  passed(await applyBoundInProcess(makeRepo(t, copying), h, { fresh: true }));
  put(h, `${AG_SKILLS}/pact-finis/SKILL.md`, 'mine now\n');
  const r = await applyBoundInProcess(makeRepo(t, asWindows), h, { fresh: true });
  refused(r, /installed files or settings entries changed/);
  assert.equal(kind(h, `${AG_SKILLS}/pact-finis`), 'folder');
  assert.equal(read(h, `${AG_SKILLS}/pact-finis/SKILL.md`), 'mine now\n');
});

// #PACT-398 C4
test('PACT-398, bad case: a copied skill whose link fails at its own place is copied again', async t => {
  const h = bothHome(t);
  passed(await applyBoundInProcess(makeRepo(t, copying), h, { fresh: true }));
  const failing = makeRepo(t, root => {
    asWindows(root);
    const p = join(root, 'gates', 'install-io.mts');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split(MAKE).length, 2);
    // The emptied folder stands again when the link fails, as when a program holds it open.
    writeFileSync(p, s.replace(MAKE, `${MAKE}\n  if (${OWN}) { mkdirSync(path, { recursive: true }); ${FAIL} }`));
  });
  const r = await applyBoundInProcess(failing, h, { fresh: true });
  passed(r);
  assert.match(r.stdout, /^copied \.gemini\/config\/skills\/pact-finis: a link could not be made\r?$/m, r.out);
  assert.doesNotMatch(r.stdout, /^MISMATCH/m, r.out);
  for (const f of ['SKILL.md', 'agents/openai.yaml']) assert.equal(read(h, `${AG_SKILLS}/pact-finis/${f}`), read(h, `.pact/skills/pact-finis/${f}`), f);
  assert.ok(record(h).files.some(f => f.path === `${AG_SKILLS}/pact-finis/SKILL.md`));
});

// #PACT-398 C2, C4
test('PACT-398: where no link can be made, copied skills stay copies and the install settles', async t => {
  const h = home(t);
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  config(h, [], ['antigravity']);
  passed(await applyBoundInProcess(makeRepo(t, copying), h, { fresh: true }));
  const repo = makeRepo(t, root => {
    asWindows(root);
    const p = join(root, 'gates', 'install-io.mts');
    const s = readFileSync(p, 'utf8');
    assert.equal(s.split(MAKE).length, 2);
    writeFileSync(p, s.replace(MAKE, `${MAKE}\n  ${FAIL}`));
  });
  passed(await applyBoundInProcess(repo, h, { fresh: true }));
  assert.equal(kind(h, `${AG_SKILLS}/pact-finis`), 'folder');
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
});

// A harness may name `skill-copies` itself: it gets copies on every system (#PACT-141 C2).
test('C19: a harness that does not discover a linked skill gets copies, beside another harness\'s links, and they come out again', async t => {
  const repo = makeRepo(t, copying);
  const h = codexHome(t);
  mkdirSync(at(h, '.gemini/config'), { recursive: true });
  config(h, [], ['codex', 'antigravity']);
  const dry = await installInProcess(repo, h);
  passed(dry);
  assert.doesNotMatch(dry.stdout, /^WARN: a skill link cannot be made|^ {2}link \.gemini\//m, dry.out);
  passed(await applyBoundInProcess(repo, h));
  const AG = '.gemini/config/skills';
  assert.deepEqual([kind(h, `${SKILLS}/pact-finis`), kind(h, `${AG}/pact-finis`)], ['link', 'folder']);
  assert.equal(read(h, `${AG}/pact-finis/SKILL.md`), read(h, '.pact/skills/pact-finis/SKILL.md'));
  assert.ok(record(h).files.some(f => f.path === `${AG}/pact-finis/SKILL.md` && f.harness === 'antigravity'));
  assert.deepEqual(links(h).map(l => l[0]), Array(11).fill('codex'));
  const again = await installInProcess(repo, h);
  passed(again);
  assert.match(again.stdout, /^Nothing to do\.\r?$/m, again.out);
  config(h, [], ['codex']);
  passed(await applyBoundInProcess(repo, h));
  assert.equal(kind(h, `${AG}/pact-finis`), 'absent');
});

// #PACT-332 C6
test('C6: applying over an install made while banish was locked removes its Codex policy file and keeps every other command\'s', async t => {
  const BANISH = 'pact/commands/banish.md';
  const shipped = readFileSync(join(REPO, ...BANISH.split('/')), 'utf8');
  assert.doesNotMatch(shipped, /^disable-model-invocation:/m, 'banish ships unlocked');
  const repo = makeRepo(t, root => writeFileSync(join(root, ...BANISH.split('/')), shipped.replace(/\n---\n/, '\ndisable-model-invocation: true\n---\n')));
  const h = codexHome(t);
  config(h, []);
  passed(await applyBoundInProcess(repo, h, { fresh: true }));
  const policy = n => `.pact/skills/pact-${n}/agents/openai.yaml`;
  assert.equal(kind(h, policy('banish')), 'file', 'control: the locked banish had a policy file');
  writeFileSync(join(repo, ...BANISH.split('/')), shipped);
  commitAll(repo, 'banish unlocked');
  passed(await applyBoundInProcess(repo, h));
  assert.equal(kind(h, policy('banish')), 'absent');
  assert.doesNotMatch(read(h, '.pact/skills/pact-banish/SKILL.md'), /disable-model-invocation/);
  for (const n of ['finis', 'scry', 'help']) assert.equal(read(h, policy(n)), 'policy:\n  allow_implicit_invocation: false\n', n);
  assert.ok(!record(h).files.some(f => f.path === policy('banish')), 'the record no longer lists it');
});
