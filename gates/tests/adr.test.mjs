// Decisions say only what holds now: no page is marked as replaced instead of edited, no link leads to a deleted
// page, and every deleted page has a row in the index's Deleted list. Backs the rule "When a decision changes".
// It can't tell whether a page is true, and it knows only the words in MARK. It doesn't read the index's own lines,
// or a link written `[x](<path>)` or `[x]: path`.
// A page deleted from the end of the numbers, with no row, gets past it. That TO_REWRITE never grows is held by review.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { REPO, assertFails, assertPasses, moduleResult } from './text.mjs';

const FOLDER = 'docs/adr/';
const INDEX = `${FOLDER}README.md`;
const RULE = '"When a decision changes" in docs/agents/work-records.md';

/** Pages that still carry a mark, by the item that rewrites them. A rewrite takes its page off; nothing is ever added. */
const TO_REWRITE = {
  'PACT-402': ['0031', '0042', '0046', '0049', '0052', '0054', '0081', '0159', '0192', '0220'],
  'PACT-403': ['0032', '0062', '0068'],
  'PACT-404': ['0006', '0009', '0010', '0012', '0014', '0019', '0028', '0055', '0056', '0060', '0128', '0133', '0137', '0165'],
  'PACT-405': ['0027', '0044', '0045', '0053', '0065', '0066', '0079', '0080', '0098', '0101', '0119', '0135', '0143', '0147'],
  'PACT-406': ['0030', '0033', '0041', '0047', '0048', '0057', '0061', '0063', '0070', '0094', '0096', '0141', '0148', '0168', '0190', '0223'],
  'PACT-407': ['0036', '0124', '0151', '0163', '0175', '0187', '0203', '0204'],
  'PACT-408': ['0140', '0182', '0193', '0195', '0196'],
};

/** Numbers that no page on the main branch ever had. */
const NEVER_USED = ['0037', '0102', '0103', '0105', '0107', '0109', '0110', '0111', '0112', '0113', '0114', '0179', '0180', '0183'];

const PAGE = /^docs\/adr\/(\d{4})-[^/]+\.md$/;
/** A page's word, above its first section, that a later one replaced or changed it. A quoted word is talk about marks, not one. */
const MARK = /(?<!["“`])\b(?:Superseded|Amended|Replaced|Reversed|No longer true)\b|\b(?:superseded|amended|replaced|reversed) (?:in part )?by (?:\[|ADR\b|[A-Z]+-\d|#\d)/;
/** The same in a later section, where only a line that starts with the word is one: a dated line may say what changed. */
const MARK_LINE = /^(?:[-*] )?(?:\*\*)?(?:Superseded|Amended|Replaced|Reversed|No longer true)\b/m;
const LINK = /\]\(([^)\s#]+)/g;

/** Whether a page carries a mark. */
const isMarked = text => MARK.test(text.split(/^## /m)[0]) || MARK_LINE.test(text);

/** What is wrong in `tree`, each Markdown file's text by its path, as a gate module prints it. */
function adrResult(tree, toRewrite, neverUsed) {
  const out = [];
  const fail = (rule, what, next) => out.push(`FAIL ${rule}: ${what}`, `NEXT: ${next} The rule is ${RULE}.`);
  const pages = new Map();
  const rows = [...(tree[INDEX] ?? '').matchAll(/^\| (\d{4}) \|/gm)].map(m => m[1]);
  for (const file of Object.keys(tree).filter(f => PAGE.test(f))) {
    const n = PAGE.exec(file)[1];
    if (pages.has(n) || rows.includes(n)) fail('adr-number', `${file} takes a number already used`, 'give the page the next number after the highest in the index, the Deleted list included; or, for a page brought back, take its row off that list.');
    pages.set(n, file);
  }

  for (const [n, file] of pages) {
    const marked = isMarked(tree[file]);
    if (marked && !toRewrite.includes(n)) fail('adr-mark', `${file} carries a line saying a later decision replaced or changed it`, 'edit the page so it says only what holds now and drop the line, or delete the page if nothing in it holds.');
    if (!marked && toRewrite.includes(n)) fail('adr-list', `${file} carries no mark, and is still on the list of pages to rewrite`, 'take its number off TO_REWRITE in this test.');
  }
  for (const n of toRewrite) if (!pages.has(n)) fail('adr-list', `${n} has no page, and is still on the list of pages to rewrite`, 'take its number off TO_REWRITE in this test.');

  for (const [file, text] of Object.entries(tree)) {
    for (const m of text.matchAll(LINK)) {
      const to = posix.join(posix.dirname(file), m[1]);
      if (PAGE.test(to) && !(to in tree)) fail('adr-link', `${file} links to ${to}, which isn't there`, 'point the link at the page that replaced it, or make it plain text; in a dated log, link the file on GitHub at a commit that has it.');
    }
  }

  const last = Math.max(0, ...[...pages.keys(), ...rows].map(Number));
  for (let i = 1; i <= last; i++) {
    const n = String(i).padStart(4, '0');
    if (!pages.has(n) && !rows.includes(n) && !neverUsed.includes(n)) fail('adr-row', `ADR ${n} has no page, and no row in the Deleted list of ${INDEX}`, 'add its row: number, old title, what replaced it, date.');
  }
  return moduleResult(out.length ? 1 : 0, [...out, `RESULT: ${out.length ? 'fail' : 'pass'}`].join('\n'));
}

// When a decision changes
test('every ADR says only what holds, every link to one leads to a page, and every deleted one has a row', () => {
  // Untracked files count, so a new page is read before it is staged; a file deleted but not staged doesn't.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '*.md'], { cwd: REPO, encoding: 'utf8', timeout: 60_000 }).split('\0').filter(f => f && existsSync(join(REPO, f)));
  assert.ok(files.includes(INDEX) && files.some(f => PAGE.test(f)), 'control: the index and the pages were found');
  assertPasses(adrResult(Object.fromEntries(files.map(f => [f, readFileSync(join(REPO, f), 'utf8')])), Object.values(TO_REWRITE).flat(), NEVER_USED));
});

// When a decision changes
{
  const base = () => ({
    [INDEX]: '- [0001](0001-a.md)\n- [0003](0003-c.md)\n- [0005](0005-e.md)\n\n## Deleted\n\n| 0002 | Old | [0003](0003-c.md) | 2026-01-01 |\n',
    'docs/adr/0001-a.md': '# A\n\nReplaces ADR 0002. The file is replaced by a rename. A page used to say "Superseded by" at its top.\n\n## Why\n\nIt was superseded by habit.\n\n## How this was decided\n\n- **2026-01-01.** Amended by X-1: the name.\n',
    'docs/adr/0003-c.md': '# C\n\nAmended by [ADR 0001](0001-a.md): not rewritten yet.\n',
    'docs/adr/0005-e.md': '# E\n',
    'docs/log/old.md': 'See [ADR 0001](../adr/0001-a.md#why) and [ADR 0002](https://github.com/o/r/blob/abc/docs/adr/0002-b.md).\n',
  });
  const run = tree => adrResult(tree, ['0003'], ['0004']);
  const opens = line => tree => ({ ...tree, 'docs/adr/0001-a.md': `# A\n\n${line}\n` });
  const without = path => tree => Object.fromEntries(Object.entries(tree).filter(([f]) => f !== path));
  const next = what => new RegExp(`^NEXT: ${what}.*"When a decision changes" in docs/agents/work-records\\.md\\.$`, 'm');
  const rows = [
    { id: 'superseded', plant: opens('Superseded in part by [ADR 0003](0003-c.md).'), fails: ['adr-mark'], says: next('edit the page'), why: 'the old habit' },
    { id: 'amended-bold', plant: opens('**Amended** by X-1 (2026-01-01).'), fails: ['adr-mark'], why: 'a bold mark, naming no ADR' },
    { id: 'replaced', plant: opens('Replaced by [ADR 0003](0003-c.md).'), fails: ['adr-mark'], why: 'another word for it' },
    { id: 'reversed-mid-line', plant: opens('X-1. Reversed by [ADR 0003](0003-c.md).'), fails: ['adr-mark'], why: 'a mark that does not start its line' },
    { id: 'part-superseded', plant: opens('Its second part is superseded by [ADR 0003](0003-c.md).'), fails: ['adr-mark'], why: 'a mark inside a sentence' },
    { id: 'by-an-item', plant: opens('The folder is reversed by X-1.'), fails: ['adr-mark'], why: 'a mark that names an item, not an ADR' },
    { id: 'below-a-heading', plant: opens('Text.\n\n## Status\n\nSuperseded by [ADR 0003](0003-c.md).'), fails: ['adr-mark'], why: 'pages kept the mark under a Status heading too' },
    { id: 'undated-bullet', plant: opens('Text.\n\n## How this was decided\n\n- **No longer true above:** the name.'), fails: ['adr-mark'], why: 'a note at the end leaves the text above it wrong' },
    { id: 'rewritten-still-listed', plant: tree => ({ ...tree, 'docs/adr/0003-c.md': '# C\n' }), fails: ['adr-list'], says: next('take its number off'), why: 'the list only gets shorter if a rewritten page must leave it' },
    { id: 'dead-link', plant: tree => ({ ...tree, 'docs/log/old.md': 'See [ADR 0002](../adr/0002-b.md#why).\n' }), fails: ['adr-link'], says: next('point the link'), why: 'a link to a deleted page' },
    { id: 'missing-row', plant: tree => ({ ...tree, [INDEX]: '- [0001](0001-a.md)\n' }), fails: ['adr-row'], says: next('add its row'), why: 'a page deleted with no row' },
    { id: 'number-reused', plant: tree => ({ ...tree, 'docs/adr/0002-new.md': '# New\n' }), fails: ['adr-number'], says: next('give the page the next number'), why: 'an old citation would lead to another decision' },
    { id: 'number-twice', plant: tree => ({ ...tree, 'docs/adr/0005-f.md': '# F\n' }), fails: ['adr-number'], why: 'two sessions took the next number at once' },
    { id: 'listed-page-deleted', plant: tree => ({ ...without('docs/adr/0003-c.md')(tree), [INDEX]: '| 0002 | Old | 0005 | 2026-01-01 |\n| 0003 | C | 0005 | 2026-01-01 |\n' }), fails: ['adr-list'], why: 'a listed page deleted with its row' },
  ];
  test('adr pages: base passes', () => assertPasses(run(base())));
  for (const r of rows) test(`adr pages: ${r.id}`, () => assertFails(run(r.plant(base())), r.fails, r.says));
  test('adr pages: base passes after the rows', () => assertPasses(run(base())));
}
