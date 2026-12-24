// The pact's own entries file, docs/threat-entries.json, traced to
// docs/threat-model.md in both directions (#PACT-128 C16).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkEntries, draftEntries, parseEntries } from '../../pact/tools/coverage.mjs';
import { REPO } from './text.mjs';

const repoText = path => readFileSync(join(REPO, path), 'utf8').replace(/\r\n/g, '\n');
const MODEL = repoText('docs/threat-model.md');

/** The sources of text the Text into a session boundary lists under Crosses, by the entry id each one has. */
const SOURCES = {
  text_steers_from_tracker_text: 'tracker text',
  text_steers_from_outside_pull_request: 'outside pull requests read as text',
  text_steers_from_cloned_repo_file: "a cloned repo's files",
  text_steers_from_fetched_page: 'fetched pages',
  text_steers_from_session_message: "other sessions' messages and hand-offs",
  text_steers_from_trigger_prompt: "a trigger's prompt",
  text_steers_from_mic_transcript: 'a mic transcript',
  text_steers_from_handed_file: 'a file someone hands a session to load',
  text_steers_from_decision_model: "a decision model's answer",
  text_steers_from_coverage_hint: "`coverage`'s answer and hint, from any backend, Jev's included",
  text_steers_from_vault_name: "the vault, item and field names signet's `list` prints, and `linear-app guide` with it",
};

/** The single allow-listed qualifier on the tracker text bullet. */
const TRACKER_QUALIFIER = " (the owner's pinned private tracker text in a local session is inside the root of trust and doesn't cross, as `docs/agents/issue-tracker.md` says, and a cloud session reads it as data)";

/** The only draft ids the file may split, each into its pieces. */
const SPLIT = ['text_steers_a_session', 'out_of_scope_1', 'out_1'];

/** What the Text steers a session bullet says before what goes on to `text_steers_rest`. */
const STEERS_HEAD = 'Text steers a session. Any text a session or lens reads can move it, in auto mode before the owner sees it, ';

/** What differs between Crosses and `SOURCES`: a non-bullet line, a missing source, or an extra source or note. */
function sourceProblems(model) {
  const section = model.split('\n### Text into a session\n')[1]?.split('\n### ')[0] ?? '';
  const crosses = /\*\*Crosses:\*\*\n([\s\S]*?)\n\n\*\*Controls:\*\*/.exec(section)?.[1] ?? '';
  const lines = crosses.split('\n').filter(l => l !== '');
  const out = [];
  const seen = new Set();
  const byPhrase = new Map(Object.values(SOURCES).map(p => [p, p]));
  for (const line of lines) {
    if (!line.startsWith('- ')) {
      out.push(`Crosses has a non-bullet line: ${line}`);
      continue;
    }
    let item = line.slice(2).replace(/\.$/, '');
    if (item === 'tracker text') {
      out.push('Crosses no longer lists the tracker text qualifier');
      continue;
    }
    if (item === `tracker text${TRACKER_QUALIFIER}`) item = 'tracker text';
    if (!byPhrase.has(item)) out.push(`Crosses lists a source with no entry: ${item.replace(/\s+/g, '')}`);
    else if (seen.has(item)) out.push(`Crosses lists a source twice: ${item}`);
    else seen.add(item);
  }
  for (const phrase of byPhrase.keys()) {
    if (!seen.has(phrase)) out.push(`Crosses no longer lists: ${phrase}`);
  }
  return out;
}

/** Every way `file`, an entries file's text, fails to trace to `model`, a threat model's text. */
function problems(model, file) {
  const doc = parseEntries(file);
  const draft = draftEntries(model);
  const from = { ...doc.from };
  const ids = [...Object.keys(doc.entries), ...Object.keys(doc.scope)];
  const draftIds = [...Object.keys(draft.entries), ...Object.keys(draft.scope)];
  const out = sourceProblems(model);
  for (const id of ids) {
    if (Object.hasOwn(from, id)) {
      if (!SPLIT.includes(from[id]) || !draftIds.includes(from[id])) out.push(`${id}: split from ${from[id]}, which may not be split or is no draft id`);
    } else if (!draftIds.includes(id)) out.push(`${id}: no draft id, and no from`);
  }
  for (const id of draftIds) if (!ids.includes(id) && !Object.values(from).includes(id)) out.push(`${id}: a draft id the file leaves out`);
  for (const map of ['entries', 'scope']) {
    for (const [id, text] of Object.entries(doc[map])) {
      if (!Object.hasOwn(from, id) && Object.hasOwn(draft[map], id) && text !== draft[map][id]) out.push(`${id}: not the draft's text`);
    }
  }
  const sourced = Object.keys(doc.entries).filter(id => id.startsWith('text_steers_from_'));
  for (const id of new Set([...sourced, ...Object.keys(SOURCES)])) {
    const phrase = SOURCES[id]?.replaceAll('`', '');
    if (!phrase || from[id] !== 'text_steers_a_session') out.push(`${id}: no source, or not split from text_steers_a_session`);
    else if (!doc.entries[id].includes(`from ${phrase}`)) out.push(`${id}: its text doesn't name its source`);
  }
  const steers = draft.entries.text_steers_a_session ?? '';
  if (!steers.startsWith(STEERS_HEAD) || !doc.entries.text_steers_rest?.endsWith(steers.slice(STEERS_HEAD.length))) out.push('text_steers_rest: no longer holds what the bullet says beyond its sources');
  // The scope bullet's five indented sub-bullets, joined, match the draft's text as entries and as scope alike.
  // PACT-297: the draft reads them from the mdast tree, so their bullet markers are markup, not text.
  for (const [map, whole] of [['entries', 'out_of_scope_1'], ['scope', 'out_1']]) {
    const pieces = ['a', 'b', 'c', 'd', 'e'].map(k => doc[map][`${whole}_${k}`]);
    if (`Out of scope: ${pieces.join(' ')}` !== draft[map][whole]) out.push(`${whole}: its five pieces don't make up the draft's text`);
  }
  // #PACT-145 C3
  checkEntries({ v: 1, source: 'draft', ...draft });
  return out;
}

const file = () => repoText('docs/threat-entries.json');
const edited = change => {
  const doc = JSON.parse(file());
  change(doc);
  return JSON.stringify(doc);
};
/** `MODEL` with `from` turned into `to`; fails when the model no longer holds `from`. */
const reworded = (from, to) => {
  assert.ok(MODEL.includes(from), `the threat model no longer holds: ${from}`);
  return MODEL.replace(from, to);
};

test("the pact's entries file passes the check and traces to the threat model both ways", () => {
  assert.deepEqual(problems(MODEL, file()), []);
});

for (const [label, model, entries, says] of [
  ['a planted id with no source', () => MODEL, () => edited(d => (d.entries.planted = 'A planted entry.')), /planted: no draft id/],
  ['a draft id left out', () => MODEL, () => edited(d => delete d.entries.posts_are_public), /posts_are_public: a draft id the file leaves out/],
  ['a reworded class', () => reworded('Reports, step logs', 'Reports and step logs'), file, /posts_are_public: not the draft's text/],
  ['a new source', () => reworded('- a mic transcript', '- a mic transcript\n- a shared whiteboard'), file, /a source with no entry: asharedwhiteboard/],
  ['a parenthetical source in Crosses', () => reworded('- fetched pages', '- fetched pages (and MCP tool outputs)'), file, /a source with no entry: fetchedpages\(andMCPtooloutputs\)/],
  ['tracker text missing its qualifier', () => reworded(`- tracker text${TRACKER_QUALIFIER}`, '- tracker text'), file, /Crosses no longer lists the tracker text qualifier/],
]) {
  // #PACT-145 C3
  test(`bad case: ${label} fails the trace`, () => {
    assert.match(problems(model(), entries()).join('\n'), says);
  });
}
