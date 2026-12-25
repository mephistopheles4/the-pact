// The poster's edit surfaces (#413), on JSON posts (#524). Every case runs
// in-process against a fake GitHub behind an injected gh, as the poster's
// other tests do, so no case needs gh or the network. Each test backs one
// acceptance claim, named in the comment above it. An edit's body file holds
// the session's part only: the poster adds the `Signed:` line, and nothing
// else after it (PACT-115).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXAMPLES, SURFACES } from '../../pact/tools/poster.mts';
import { postDoc } from './poster-post.mts';
import { tempDir, writeTree } from './tree.mts';

const ME = 'tester';
const TARGET = `${ME}/sandbox`;
const API = `https://api.github.com/repos/${TARGET}`;
const WEB = `https://github.com/${TARGET}`;
const MACHINE = { home: '/srv/home/tester', tmp: '/tmp', user: ME, host: 'buildhost' };
const LABEL = 'pact-413';
/** What an item the poster posted holds before an edit. */
const SIGNED = `A plain body.\n\nSigned: ${LABEL}\n`;
/** The body the poster sends for a plain edit of a plain item. */
const EDITED = `A plain body.\n\nSigned: ${LABEL}`;

const EDITS = ['issue-edit', 'pull-request-edit', 'issue-comment-edit', 'review-thread-reply-edit'];
const PATHS = {
  'issue-edit': `repos/${TARGET}/issues/5`,
  'pull-request-edit': `repos/${TARGET}/pulls/7`,
  'issue-comment-edit': `repos/${TARGET}/issues/comments/9001`,
  'review-thread-reply-edit': `repos/${TARGET}/pulls/comments/8080`,
};
const ARGS = {
  'issue-edit': { issue: 5 },
  'pull-request-edit': { pr: 7 },
  'issue-comment-edit': { issue: 5, comment: 9001 },
  'review-thread-reply-edit': { pr: 7, comment: 8080 },
};
const URLS = {
  'issue-edit': `${WEB}/issues/5`,
  'pull-request-edit': `${WEB}/pull/7`,
  'issue-comment-edit': `${WEB}/issues/5#issuecomment-9001`,
  'review-thread-reply-edit': `${WEB}/pull/7#discussion_r8080`,
};
const DRY_EDIT = 'dry-run: the item was not read; edit/changed, edit/ask, edit/status, edit/confirm, post/tracker and the content scan of the full body did not run';

/** The items a fake GitHub holds, each with `body` as its current text. */
function items(body = SIGNED, user = ME): Record<string, any> {
  const u = { login: user };
  return {
    [`repos/${TARGET}/issues/5`]: { number: 5, body, user: u },
    [`repos/${TARGET}/issues/7`]: { number: 7, body, user: u, pull_request: { url: `${API}/pulls/7` } },
    [`repos/${TARGET}/pulls/7`]: { number: 7, body, user: u },
    [`repos/${TARGET}/issues/comments/9001`]: { id: 9001, body, user: u, issue_url: `${API}/issues/5` },
    [`repos/${TARGET}/issues/comments/9002`]: { id: 9002, body, user: u, issue_url: `${API}/issues/6` },
    [`repos/${TARGET}/issues/comments/9003`]: { id: 9003, body, user: u, issue_url: `${API}/issues/7` },
    [`repos/${TARGET}/pulls/comments/8080`]: { id: 8080, body, user: u, in_reply_to_id: 55, pull_request_url: `${API}/pulls/7` },
    [`repos/${TARGET}/pulls/comments/55`]: { id: 55, body, user: u, in_reply_to_id: null, pull_request_url: `${API}/pulls/7` },
  };
}

/** A gh that answers the login and repo reads, item reads and PATCHes, recording each call. `tamper` changes a read made after a PATCH; `repo` is the one repo there is, and `owner` the owner GitHub gives for it. */
function world({ repo = TARGET, owner = repo.split('/')[0], store = items(), tamper = x => x, fail = {} } = {}) {
  const calls = [];
  let patched = false;
  const gh = (args, input) => {
    calls.push({ args: [...args], input });
    const method = args[args.indexOf('--method') + 1];
    const path = args[args.indexOf('--method') + 2];
    const after = patched ? 'after' : 'before';
    const failed = fail[`${method} ${after}`] ?? fail[`${method} ${path} ${after}`];
    if (failed) return { ok: false, stdout: '', stderr: failed };
    if (method === 'GET' && path === 'user') return { ok: true, stdout: JSON.stringify({ login: ME }), stderr: '' };
    if (method === 'GET' && path === `repos/${repo}`) return { ok: true, stdout: JSON.stringify({ owner: { login: owner } }), stderr: '' };
    if (!Object.hasOwn(store, path)) return { ok: false, stdout: '', stderr: 'HTTP 404: Not Found' };
    if (method === 'PATCH') {
      patched = true;
      store[path] = { ...store[path], body: JSON.parse(input).body };
      return { ok: true, stdout: JSON.stringify(store[path]), stderr: '' };
    }
    const item = structuredClone(store[path]);
    const back = patched ? tamper(item) : item;
    return { ok: true, stdout: typeof back === 'string' ? back : JSON.stringify(back), stderr: '' };
  };
  return { gh, calls, store };
}

/** Edit on `surface` through `w`: the post document, its body file, and the run. `change` reshapes the document; `omit` drops fields. */
function edit(t, surface, w, { body = 'A plain body.\n', signer = LABEL, args = ARGS[surface], env = {}, dry = false, change = d => d } = {}) {
  const dir = tempDir(t, 'pact-poster-edit-');
  writeTree(dir, { 'body.md': body });
  const doc = change({ repo: TARGET, signer, body_file: 'body.md', ...args });
  return postDoc(surface, doc, dir, { gh: w.gh, env, ...MACHINE }, dry);
}

const last = r => r.lines.at(-1);
const patches = w => w.calls.filter(c => c.args.includes('PATCH'));
const refusedBy = (r, rule, where) => r.code === 2 && r.lines.some(l => l.startsWith(`REFUSED ${rule} ${where}`));
const sentBody = w => JSON.parse(patches(w)[0].input).body;
const text = r => r.lines.join(' | ');

// #413 C1, #524 C1, PACT-115 C3
test('C1: each edit surface takes its fields with a signer, edits with its documented post, and refuses a missing signer, or a reason', t => {
  for (const surface of EDITS) {
    assert.ok(Object.hasOwn(SURFACES, surface), surface);
    assert.ok(Object.hasOwn(EXAMPLES, surface), surface);
    const r = edit(t, surface, world());
    assert.equal(last(r), `RESULT: verified ${surface} ${URLS[surface]} as ${ME}`, `${surface}: ${text(r)}`);
    const w = world();
    const m = edit(t, surface, w, { change: d => Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'signer')) });
    assert.ok(refusedBy(m, 'post/missing', 'signer'), `${surface} without signer: ${text(m)}`);
    const old = edit(t, surface, w, { change: d => ({ ...d, reason: 'fixed a wrong link' }) });
    assert.ok(refusedBy(old, 'post/unknown', 'reason'), `${surface} with a reason: ${text(old)}`);
    assert.equal(w.calls.length, 0);
  }
});

// PACT-5: an edit drafted from a read that is no longer current
test("PACT-5: an edit whose read_at isn't the item's updated_at is refused edit/changed with no PATCH; the same time, or no read_at, sends", t => {
  const read_at = '2026-12-24T07:00:00Z';
  const at = updated_at => Object.fromEntries(Object.entries(items()).map(([k, v]) => [k, { ...v, updated_at }]));
  const drafted = d => ({ ...d, read_at });
  for (const surface of EDITS) {
    const moved = world({ store: at('2026-12-24T07:00:01Z') });
    const r = edit(t, surface, moved, { change: drafted });
    assert.ok(refusedBy(r, 'edit/changed', 'item'), `${surface}: ${text(r)}`);
    assert.ok(r.lines.some(l => l.startsWith('NEXT: ') && l.includes('Read it again')), text(r));
    assert.equal(patches(moved).length, 0);
    assert.ok(refusedBy(edit(t, surface, world({ store: at('2026-12-24T06:59:59Z') }), { change: drafted }), 'edit/changed', 'item'), `${surface}: an earlier time`);
    const same = world({ store: at(read_at) });
    assert.equal(edit(t, surface, same, { change: drafted }).code, 0, surface);
    assert.equal(patches(same).length, 1);
    // Left out, the edit goes as it did before the field existed.
    assert.equal(edit(t, surface, world({ store: at('2026-12-24T07:00:01Z') })).code, 0, surface);
  }
  // Another account's item is refused for its author alone, its time never compared.
  const theirs = edit(t, 'issue-edit', world({ store: Object.fromEntries(Object.entries(items(SIGNED, 'stranger')).map(([k, v]) => [k, { ...v, updated_at: '2026-12-24T07:00:01Z' }])) }), { change: drafted });
  assert.deepEqual(theirs.lines.filter(l => l.startsWith('REFUSED ')), ['REFUSED edit/author item'], text(theirs));
  // An answer with no updated_at can't be compared, so nothing is sent.
  const none = world();
  const u = edit(t, 'issue-edit', none, { change: drafted });
  assert.equal(u.code, 4, text(u));
  assert.equal(patches(none).length, 0);
});

// PACT-304: an edit goes by the same owner check as a post
test('PACT-304: an edit on a repo an organization owns goes out once, and one on a repo GitHub now gives another owner is refused before the item is read', t => {
  const repo = 'some-org/sandbox';
  const surface = 'issue-comment-edit';
  const change = d => ({ ...d, repo });
  const store = { [`repos/${repo}/issues/comments/9001`]: { id: 9001, body: SIGNED, user: { login: ME }, issue_url: `https://api.github.com/repos/${repo}/issues/5` } };
  const w = world({ repo, store });
  const r = edit(t, surface, w, { change });
  assert.equal(last(r), `RESULT: verified ${surface} https://github.com/${repo}/issues/5#issuecomment-9001 as ${ME}`, text(r));
  assert.equal(patches(w).length, 1);
  const moved = world({ repo, store, owner: 'someone' });
  const m = edit(t, surface, moved, { change });
  assert.ok(refusedBy(m, 'owner/github', 'repo'), text(m));
  assert.deepEqual(moved.calls.map(c => c.args.at(-1)), ['user', `repos/${repo}`]);
});

// #524 C2: fields an edit does not take (quote and intent are an ask item's)
test('C2: kind, title, labels and answers on an edit are refused post/field, and nothing is sent', t => {
  for (const extra of [{ kind: 'note' }, { title: 'A title' }, { labels: ['x'] }, { answers: 'issue 5' }]) {
    const w = world();
    const r = edit(t, 'issue-comment-edit', w, { change: d => ({ ...d, ...extra }) });
    assert.ok(refusedBy(r, 'post/field', Object.keys(extra)[0]), text(r));
    assert.equal(w.calls.length, 0);
  }
});

// #413 C2, #524 C2
test('C2: a signer out of shape, and a body over the limit, are refused', t => {
  const s = 'issue-comment-edit';
  const cases: [{ signer?: string, body?: string }, string, string][] = [
    [{ signer: 'Pact-413' }, 'post/pattern', 'signer'],
    [{ signer: '-pact' }, 'post/pattern', 'signer'],
    [{ signer: 'p'.repeat(51) }, 'post/pattern', 'signer'],
    [{ body: `${'x'.repeat(65536 - 10)}\n` }, 'text/body-length', 'body'],
  ];
  for (const [opts, rule, where] of cases) {
    const w = world();
    const r = edit(t, s, w, opts);
    assert.ok(refusedBy(r, rule, where), `${rule}: ${text(r)}`);
    assert.equal(w.calls.length, 0, rule);
  }
});

// #413 C3, #524 C13: the poster renders the body, so its parts and line breaks are its own
test('C3: the request is one PATCH of { body }: the body file, then the signature', t => {
  for (const surface of EDITS) {
    for (const body of ['A plain body.\n', 'A plain body.', 'A plain body.\n\n\n', 'A plain body.\r\n']) {
      const w = world();
      const r = edit(t, surface, w, { body });
      assert.equal(r.code, 0, `${surface}: ${text(r)}`);
      const p = patches(w);
      assert.equal(p.length, 1);
      assert.deepEqual(p[0].args, ['api', '--hostname', 'github.com', '--method', 'PATCH', PATHS[surface], '--input', '-']);
      assert.deepEqual(JSON.parse(p[0].input), { body: EDITED });
    }
  }
});

// #413 C4
test("C4: a live environment secret's value in the body is refused before gh is called", t => {
  const secret = 'zebra-quokka-42';
  const env = { MY_API_KEY: secret };
  const w = world();
  const r = edit(t, 'issue-comment-edit', w, { body: `Key ${secret}.\n`, env });
  assert.ok(r.lines.some(l => l.startsWith('REFUSED secret/env ')), text(r));
  assert.equal(w.calls.length, 0);
  assert.ok(!r.lines.join('\n').includes(secret));
});

// #441 C5: a token shape or an email address in the body or the item no longer stops an edit
test('C5: an edit whose body and item hold a token shape and an email address goes through', t => {
  const email = 'alice' + '@' + 'example.org';
  const token = 'gh' + 'p_' + 'A1'.repeat(18);
  const w = world({ store: items(`Mail ${email}, key ${token}.\n\nSigned: ${LABEL}\n`) });
  const r = edit(t, 'issue-comment-edit', w, { body: `Mail ${email}, key ${token}, and more.\n` });
  assert.equal(r.code, 0, text(r));
  assert.equal(patches(w).length, 1);
});

// #413 C5
test('C5: an item by another author is refused as edit/author, with no PATCH', t => {
  for (const surface of EDITS) {
    const w = world({ store: items(SIGNED, 'stranger') });
    const r = edit(t, surface, w);
    assert.ok(refusedBy(r, 'edit/author', 'item'), `${surface}: ${text(r)}`);
    assert.equal(patches(w).length, 0);
    assert.ok(!r.lines.join('\n').includes('stranger'));
  }
});

// #394 C27: an item another account wrote is read no further, so its text never reaches the readers; an own item in the wrong place is still read.
test('C27: an item another login wrote is refused as edit/author alone, before its text is read', t => {
  const secret = 'zebra-quokka-42';
  const env = { MY_API_KEY: secret };
  const refused = r => r.lines.filter(l => l.startsWith('REFUSED '));
  // Unsigned, so the body rules would add a refusal if they read it.
  const w = world({ store: items(`Key ${secret}.\n`, 'stranger') });
  const r = edit(t, 'issue-comment-edit', w, { env });
  assert.deepEqual(refused(r), ['REFUSED edit/author item'], text(r));
  assert.equal(patches(w).length, 0);
  // The session's own comment, named under another issue and unsigned: in the wrong place, but still read, so the missing signature is still told.
  const own = world({ store: items(`Key ${secret}.\n`) });
  const o = edit(t, 'issue-comment-edit', own, { args: { issue: 5, comment: 9002 }, env });
  assert.deepEqual(refused(o).sort(), ['REFUSED edit/target item', 'REFUSED edit/unsigned item'], text(o));
});

// #413 C6: the item must carry the session's signature; the new body is signed by the poster
test('C6: edit/unsigned takes only the two signature forms on the item, and the poster signs the new body itself', t => {
  const s = 'issue-comment-edit';
  for (const line of [`Signed: ${LABEL}`, `Posted by ${LABEL}.`]) {
    const body = `Text.\n\n${line}\n`;
    const w = world({ store: items(body) });
    const r = edit(t, s, w);
    assert.equal(r.code, 0, `${line}: ${text(r)}`);
    assert.equal(sentBody(w), EDITED);
  }
  // A comment opened after an escaped backtick still hides the signature: it must show in both readings.
  const escaped = world({ store: items(`Text \\\`<!--\` more:\nSigned: ${LABEL}\n-->\n`) });
  assert.ok(refusedBy(edit(t, s, escaped), 'edit/unsigned', 'item'));
  assert.equal(patches(escaped).length, 0);
  // A nested opener leaves no comment behind: comments are dropped until none is left.
  const nested = world({ store: items(`Text <!<!-- x -->-- more:\nSigned: ${LABEL}\n-->\n`) });
  assert.ok(refusedBy(edit(t, s, nested), 'edit/unsigned', 'item'));
  assert.equal(patches(nested).length, 0);
  // A post that only names a comment or a fold in a code span stays editable.
  const named = `A fold opens with \`<details>\` and a comment with \`<!--\`.\n\nSigned: ${LABEL}\n`;
  assert.equal(edit(t, s, world({ store: items(named) })).code, 0);
  const bad = [
    `Text.\n\n${LABEL}\n`,
    `Text.\n\nAsk ${LABEL} to redo it.\n`,
    `Text.\n\n> Signed: ${LABEL}\n`,
    `Text.\n\n> A quoted session post.\nSigned: ${LABEL}\n`,
    `Text.\n\n\`\`\`text\nSigned: ${LABEL}\n\`\`\`\n`,
    `Text.\n\nSigned: ${LABEL}\n\nSigned: other-session\n`,
    `Text.\n\n<!--\nSigned: ${LABEL}\n-->\n`,
    `Text.\n`,
  ];
  for (const body of bad) {
    const onItem = world({ store: items(body) });
    const r = edit(t, s, onItem);
    assert.ok(refusedBy(r, 'edit/unsigned', 'item'), `item ${JSON.stringify(body)}: ${text(r)}`);
    assert.equal(patches(onItem).length, 0);
    assert.ok(!r.lines.join('\n').includes('Text.'));
  }
  // An owner's comment that ends in a one-letter pick: the letter is no signature.
  const owner = world({ store: items('Pick:\n\na\n') });
  assert.ok(refusedBy(edit(t, s, owner, { signer: 'a' }), 'edit/unsigned', 'item'));
  assert.equal(patches(owner).length, 0);
});

// #524 C6, PACT-115 C3: the session's body file never holds an owned line, so it can't forge a signature; an Edited: line is none
test('C6: a body file holding an owned line outside a fence is refused post/owned-line, and inside a fence is not; an Edited: line posts', t => {
  const s = 'issue-comment-edit';
  const lines = [`Signed: ${LABEL}`, `Signed: other-session`, `Posted by ${LABEL}.`, 'Read-back: not yet confirmed.', 'Answers: issue 5.', 'Owner decision, from chat.'];
  for (const line of lines) {
    const w = world();
    const r = edit(t, s, w, { body: `Text.\n\n${line}\n` });
    assert.ok(refusedBy(r, 'post/owned-line', 'body_file'), `${line}: ${text(r)}`);
    assert.equal(w.calls.length, 0);
    // Inside a fence a line is no owned line. An edit still reads the decision mark in the whole body (S6.4), fenced or not.
    const fenced = world();
    const f = edit(t, s, fenced, { body: `Text.\n\n\`\`\`text\n${line}\n\`\`\`\n` });
    if (line.startsWith('Owner decision')) {
      assert.ok(refusedBy(f, 'edit/decision', 'body_file'), `${line} inside a fence: ${text(f)}`);
      assert.equal(fenced.calls.length, 0);
    }
    else assert.equal(f.code, 0, `${line} inside a fence: ${text(f)}`);
  }
  for (const line of [`Edited: a line (${LABEL})`, 'Edited: no label at all']) {
    const w = world();
    const r = edit(t, s, w, { body: `Text.\n\n${line}\n` });
    assert.equal(r.code, 0, `${line}: ${text(r)}`);
    assert.equal(sentBody(w), `Text.\n\n${line}\n\nSigned: ${LABEL}`);
  }
});

// #413 C8
test('C8: the decision mark, in any case or spacing, through format characters and compatibility letters, is refused in the item and the body file', t => {
  const s = 'issue-comment-edit';
  const sig = `\n\nSigned: ${LABEL}\n`;
  const forms = [
    'OWNER   Decision, from chat.',
    'Owner\tdecision, from chat.',
    // A zero-width joiner inside a word, and full-width letters.
    `Own${String.fromCharCode(0x200d)}er decision, from chat.`,
    `${[...'Owner'].map(c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).join('')} decision, from chat.`,
  ];
  for (const form of forms) {
    // In the body file it is an owned line, so it is refused before the edit's own checks run.
    const onBody = world();
    const r = edit(t, s, onBody, { body: `${form}\n` });
    assert.ok(refusedBy(r, 'post/owned-line', 'body_file'), `${JSON.stringify(form)}: ${text(r)}`);
    assert.equal(onBody.calls.length, 0);
    assert.ok(!r.lines.join('\n').includes('from chat'));
    const onItem = world({ store: items(`${form}${sig}`) });
    assert.ok(refusedBy(edit(t, s, onItem), 'edit/decision', 'item'), `item ${JSON.stringify(form)}`);
    assert.equal(patches(onItem).length, 0);
  }
});

// #413 C9
test("C9: a comment on another item, an issue that is a pull request and a thread's first comment are edit/target; a 404 is unavailable", t => {
  const cases = [
    ['issue-comment-edit', { issue: 5, comment: 9002 }],
    ['issue-edit', { issue: 7 }],
    ['review-thread-reply-edit', { pr: 7, comment: 55 }],
    ['review-thread-reply-edit', { pr: 8, comment: 8080 }],
  ];
  for (const [surface, args] of cases) {
    const w = world();
    const r = edit(t, surface, w, { args });
    assert.ok(refusedBy(r, 'edit/target', 'item'), `${surface} ${JSON.stringify(args)}: ${text(r)}`);
    assert.equal(patches(w).length, 0);
    assert.ok(!r.lines.join('\n').includes('api.github.com'));
  }
  // A 404, and a target field of the wrong type, are unavailable, with nothing sent.
  const odd = items();
  odd[PATHS['review-thread-reply-edit']] = { ...odd[PATHS['review-thread-reply-edit']], in_reply_to_id: '55' };
  odd[PATHS['issue-edit']] = { ...odd[PATHS['issue-edit']], pull_request: 'yes' };
  for (const [surface, args, store] of [['pull-request-edit', { pr: 5 }, items()], ['review-thread-reply-edit', ARGS['review-thread-reply-edit'], odd], ['issue-edit', ARGS['issue-edit'], odd]] satisfies [string, Record<string, any>, Record<string, any>][]) {
    const w = world({ store });
    const r = edit(t, surface, w, { args });
    assert.equal(r.code, 4, `${surface}: ${text(r)}`);
    assert.equal(last(r), 'RESULT: unavailable');
    assert.equal(patches(w).length, 0);
    assert.ok(!r.lines.join('\n').includes('Signed:'));
  }
});

// #413 C11
test('C11: mismatch, unverified, failed and unavailable, each with its NEXT line', t => {
  const s = 'issue-comment-edit';
  const url = URLS[s];
  const mismatch = edit(t, s, world({ tamper: x => ({ ...x, body: 'changed' }) }));
  assert.equal(mismatch.code, 1);
  assert.ok(mismatch.lines.some(l => l.startsWith('MISMATCH body: ')));
  assert.deepEqual(mismatch.lines.slice(-2), ['NEXT: the edit landed. Never send it again. Tell the owner, with the link below and the fields named above.', `RESULT: mismatch ${url}`]);
  // The read-back sits on another issue or pull request.
  const moved = edit(t, s, world({ tamper: x => ({ ...x, issue_url: `${API}/issues/6` }) }));
  assert.equal(moved.code, 1);
  assert.ok(moved.lines.includes('MISMATCH target: it sits on another item'), text(moved));
  const r = 'review-thread-reply-edit';
  const movedReply = edit(t, r, world({ tamper: x => ({ ...x, pull_request_url: `${API}/pulls/8` }) }));
  assert.ok(movedReply.lines.includes('MISMATCH target: it sits on another item'), text(movedReply));
  const unverified = edit(t, s, world({ fail: { 'GET after': 'HTTP 502: Bad Gateway' } }));
  assert.equal(unverified.code, 1);
  assert.deepEqual(unverified.lines.slice(-2), ['NEXT: the edit landed. Never send it again. Tell the owner, with the link below.', `RESULT: unverified ${url}`]);
  const failed = edit(t, s, world({ fail: { 'PATCH before': 'HTTP 502: Bad Gateway' } }));
  assert.equal(failed.code, 3);
  assert.deepEqual(failed.lines.slice(-2), [`NEXT: the edit may have landed. Before anything else, compare the item at ${url} with what you sent: the text outside the poster's own parts against your body_file and, if you moved the read-back, that its Read-back line names your intent.comment. If all of that holds, never send it again: tell the owner its link. If any of it doesn't, send it once more, with no word from the owner. If you can't tell, or this was that second try, tell the owner, and don't send it.`, 'RESULT: failed']);
  // PACT-164: a 4xx answer means the edit didn't land.
  const refusedEdit = edit(t, s, world({ fail: { 'PATCH before': 'gh: Validation Failed (HTTP 422)' } }));
  assert.equal(refusedEdit.code, 3);
  assert.deepEqual(refusedEdit.lines, ['gh said: "gh: Validation Failed (HTTP 422)"', "NEXT: GitHub refused the edit, so nothing was changed. Fix what the lines above name and send it again, with no word from the owner. If you can't fix it, tell the owner, and go on.", 'RESULT: failed']);
  for (const w of [world({ fail: { [`GET ${PATHS[s]} before`]: 'HTTP 502: Bad Gateway' } }), world({ store: { ...items(), [PATHS[s]]: { id: 9001, body: SIGNED, user: 'not an object', issue_url: `${API}/issues/5` } } })]) {
    const r2 = edit(t, s, w);
    assert.equal(r2.code, 4, text(r2));
    assert.equal(last(r2), 'RESULT: unavailable');
    assert.equal(patches(w).length, 0);
  }
});

// #413 C12, #524 C9a
test('C12: a dry run prints the PATCH and sizes, runs the body checks, says what it did not run, and calls no gh', t => {
  const w = world();
  const r = edit(t, 'issue-edit', w, { dry: true });
  assert.equal(w.calls.length, 0);
  assert.deepEqual(r.lines, [
    `gh api --hostname github.com --method PATCH ${PATHS['issue-edit']} --input -`,
    `request: {"body":"<${[...EDITED].length} characters>"}`,
    DRY_EDIT,
    'RESULT: dry-run issue-edit',
  ]);
  const owned = edit(t, 'issue-edit', world(), { body: 'Signed: other\n', dry: true });
  assert.ok(refusedBy(owned, 'post/owned-line', 'body_file'), text(owned));
  // A body that leaves a fence open would swallow its own Signed: line.
  const open = edit(t, 'issue-edit', world(), { body: '```text\nleft open\n', dry: true });
  assert.ok(refusedBy(open, 'edit/unsigned', 'body_file'), text(open));
});

// #503: the status comment, signed status-<n>. An item may still hold old Edited: lines, plain text now.
const STATUS = 'status-5';
const OLD_REASONS = 'Edited: after Design round 1 (pact-a)\n\nEdited: after Design round 2 (pact-b)';
const STATUS_ITEM = `## Status: 0 for you, after Design round 2\n\nSigned: ${STATUS}\n\n${OLD_REASONS}`;
const STATUS_BODY = '## Status: 1 for you, after Test round 1\n';

// #503 C4
test('#503 C4: a status edit drops old Edited: lines, and the author, target, signature, decision and hidden-line checks still refuse', t => {
  const s = 'issue-comment-edit';
  const kept = world({ store: items(STATUS_ITEM) });
  const sent = edit(t, s, kept, { body: STATUS_BODY, signer: STATUS });
  assert.equal(sent.code, 0, text(sent));
  assert.equal(sentBody(kept), `${STATUS_BODY}\nSigned: ${STATUS}`);
  for (const [store, args, rule] of [
    [items(STATUS_ITEM, 'someone-else'), ARGS[s], 'edit/author'],
    [items(STATUS_ITEM), { issue: 5, comment: 9002 }, 'edit/target'],
    // The item must already be signed status-<n> and nothing else: another session's comment can't become the status comment.
    [items(`Text.\n\nSigned: pact-x\n\n${OLD_REASONS}`), ARGS[s], 'edit/unsigned'],
    [items(`Text.\n\n${OLD_REASONS}`), ARGS[s], 'edit/unsigned'],
  ] satisfies [Record<string, any>, Record<string, any>, string][]) {
    const w = world({ store });
    const r = edit(t, s, w, { body: STATUS_BODY, signer: STATUS, args });
    assert.ok(refusedBy(r, rule, 'item'), `${rule}: ${text(r)}`);
    assert.equal(patches(w).length, 0);
  }
  const cases = [
    [`${STATUS_BODY}\nSigned: pact-other\n`, 'post/owned-line'],
    [`An owner decision.\n\n${STATUS_BODY}`, 'post/owned-line'],
    [`<details>\n\n${STATUS_BODY}`, 'text/hidden-line'],
    [`<!--\n\n${STATUS_BODY}`, 'text/hidden-line'],
  ];
  for (const [body, rule] of cases) {
    const w = world({ store: items(STATUS_ITEM) });
    const r = edit(t, s, w, { body, signer: STATUS });
    assert.ok(refusedBy(r, rule, 'body_file'), `${rule}: ${text(r)}`);
    assert.equal(patches(w).length, 0);
  }
});

// ---------------------------------------------------------------- PACT-279: the block in its old place and its new one

const SAID = "Said in this session's chat, 2026-11-11. Started the intent and the task.";
const READ = '## Understood intent\n\nI read it so.\n\nRead-back: not yet confirmed.';
const WORDS = { text: 'Yes, the first one.', source: 'chat', when: '2026-11-11', role: 'both' };
const INTENT = { text: 'I read it so.', status: 'pending' };
const asks = (quote, intent = INTENT) => d => ({ ...d, quote, intent });

// PACT-279 C4
test("PACT-279 C4: an item with its block at the top is edited, its words unchanged and its block moved to the bottom; changed words or an added offer are refused edit/ask", t => {
  const old = `## The ask\n\n> ${WORDS.text}\n\n${SAID}\n\n${READ}\n\nOld text.\n\n## Why this exists\n\nA heading of the session's own.\n\nSigned: ${LABEL}`;
  const w = world({ store: items(old) });
  const r = edit(t, 'issue-edit', w, { body: 'New text.\n', change: asks([WORDS]) });
  assert.equal(r.code, 0, text(r));
  assert.equal(sentBody(w), `New text.\n\n## Why this exists\n\nThe owner said:\n\n> ${WORDS.text}\n\n${SAID}\n\n${READ}\n\nSigned: ${LABEL}`);
  for (const [quote, intent, where] of [
    [[{ ...WORDS, text: 'Yes, the second one.' }], INTENT, 'quote[0]'],
    [[{ ...WORDS, offer: 'This, or that.' }], INTENT, 'quote[0].offer'],
    [[WORDS], { ...INTENT, text: 'I read it another way.' }, 'intent'],
  ] satisfies [any[], any, string][]) {
    const no = world({ store: items(old) });
    assert.ok(refusedBy(edit(t, 'issue-edit', no, { change: asks(quote, intent) }), 'edit/ask', where), where);
    assert.equal(patches(no).length, 0);
  }
  // A skipped reading and a side with no owner words, at the top and then at the bottom; the old text's sample of a read-back line is no read-back.
  const reasons = { quote: [{ ...WORDS, role: 'intent' }], start_none: 'a note', intent_skip: 'nothing to read' };
  const ends = "Said in this session's chat, 2026-11-11. Started the intent.\n\nNo owner words started the task: a note\n\n## Understood intent\n\nSkipped: nothing to read";
  const moved = `New text.\n\n## Why this exists\n\nThe owner said:\n\n> ${WORDS.text}\n\n${ends}\n\nSigned: ${LABEL}`;
  for (const item of [`## The ask\n\n> ${WORDS.text}\n\n${ends}\n\nOld text.\n\n\`\`\`text\nRead-back: not yet confirmed.\n\`\`\`\n\nSigned: ${LABEL}`, moved]) {
    const s = world({ store: items(item) });
    const sent = edit(t, 'issue-edit', s, { body: 'New text.\n', change: d => ({ ...d, ...reasons }) });
    assert.equal(sent.code, 0, text(sent));
    assert.equal(sentBody(s), moved);
    const no = world({ store: items(item) });
    assert.ok(refusedBy(edit(t, 'issue-edit', no, { change: d => ({ ...d, ...reasons, intent_skip: 'another reason' }) }), 'edit/ask', 'intent'));
    assert.ok(refusedBy(edit(t, 'issue-edit', no, { change: d => ({ ...d, ...reasons, start_none: 'another note' }) }), 'edit/ask', 'start_none'));
    assert.ok(refusedBy(edit(t, 'issue-edit', no), 'post/missing', 'quote'));
    assert.equal(patches(no).length, 0);
  }
});

// PACT-279 C5
test('PACT-279 C5: an item with its block at the bottom is edited, whatever its own text holds; a changed offer, or no words at all, is refused', t => {
  const quote = [{ ...WORDS, offer: 'This, or that.\nI would do this.' }];
  const block = `## Why this exists\n\nThe agent offered:\n\n> This, or that.\n> I would do this.\n\nThe owner answered:\n\n> ${WORDS.text}\n\n${SAID}\n\n${READ}\n\nSigned: ${LABEL}`;
  const sample = `\`\`\`text\n${block}\n\`\`\``;
  for (const own of ['Plain text.', `## Why this exists\n\nThe session's own reason.`, `A sample post:\n\n${sample}`]) {
    const w = world({ store: items(`${own}\n\n${block}`) });
    const r = edit(t, 'issue-edit', w, { body: `${own}\n\nMore.\n`, change: asks(quote) });
    assert.equal(r.code, 0, `${own}: ${text(r)}`);
    assert.equal(sentBody(w), `${own}\n\nMore.\n\n${block}`);
  }
  // CRLF line ends and a trailing one, and a relayed decision, whose mark and Answers: line stay on top.
  const top = 'Relayed owner words, not a decision mark.\n\nAnswers: issue 5.\n\n';
  for (const [item, mark] of [[`Plain text.\n\n${block}\n`.replace(/\n/g, '\r\n'), ''], [`${top}Plain text.\n\n${block}`, top]]) {
    const w = world({ store: items(item) });
    const r = edit(t, 'issue-comment-edit', w, { body: 'More.\n', change: asks(quote) });
    assert.equal(r.code, 0, text(r));
    assert.equal(sentBody(w), `${mark}More.\n\n${block}`);
  }
  // A line added by hand around the signature hides the block from the poster, so no edit may drop it, with or without its words.
  for (const item of [`Plain text.\n\n${block}\n\nA note.`, `Plain text.\n\n${block.replace('\n\nSigned: ', '\n\nA note.\n\nSigned: ')}`]) {
    const w = world({ store: items(item) });
    for (const change of [asks(quote), d => d]) {
      const r = edit(t, 'issue-edit', w, { change });
      assert.ok(refusedBy(r, 'edit/ask', 'item'), text(r));
      assert.ok(r.lines.some(l => l.startsWith('NEXT: ') && l.includes('by hand')), text(r));
    }
    assert.equal(patches(w).length, 0);
  }
  const no = world({ store: items(`Plain text.\n\n${block}`) });
  assert.ok(refusedBy(edit(t, 'issue-edit', no, { change: asks([{ ...quote[0], offer: 'Another offer.' }]) }), 'edit/ask', 'quote[0]'));
  assert.ok(refusedBy(edit(t, 'issue-edit', no, { change: asks([WORDS]) }), 'edit/ask', 'quote[0]'));
  assert.ok(refusedBy(edit(t, 'issue-edit', no), 'post/missing', 'quote'));
  assert.equal(patches(no).length, 0);
  // A text that only ends in a fenced sample carries no block, so it is edited with no words.
  assert.equal(edit(t, 'issue-edit', world({ store: items(`A sample post:\n\n${sample}\n\nSigned: ${LABEL}`) })).code, 0);
});
