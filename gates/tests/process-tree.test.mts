// PACT-525: the hang watch ends what this walk finds, so a process it finds by mistake is ended too.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { descendants, rowsOf, type Row } from './process-tree.mts';

const row = (pid: number, parent: number, started: number, command: string): Row => ({ pid, parent, started, command });
const names = (rows: Row[]) => rows.map(r => r.command);

/** A test file with a child, two grandchildren and the program that lists them. */
const FILE = [row(720, 500, 100, 'test file'), row(804, 720, 110, 'child'), row(812, 804, 120, 'grandchild'), row(816, 804, 120, 'grandchild 2'), row(820, 720, 130, 'lister')];

test('PACT-525: each line of the system\'s list gives a row: on Windows with its start, -1 when it has none, and on Unix with 0', () => {
  const windows = rowsOf('0 0 -1 \r\n720 500 134116128000000000 "C:\\node.exe" 7 a.test.mts\r\n\r\n', true);
  assert.deepEqual(windows, [row(0, 0, -1, ''), row(720, 500, 134116128000000000, '"C:\\node.exe" 7 a.test.mts')]);
  assert.deepEqual(rowsOf('  720   500 7 a.test.mts\n', false), [row(720, 500, 0, '7 a.test.mts')]);
});

// The chain on a windows-2025 runner: wininit's parent, 720, ended at boot, and the runner hangs below wininit.
test('PACT-525: a process that started before the one holding its parent id is a stranger, and it and the runner below it are left alone', () => {
  const runner = [row(856, 720, 1, 'wininit'), row(900, 856, 2, 'services'), row(3304, 900, 3, 'agent'), row(8184, 3304, 4, 'Runner.Listener'), row(3704, 8184, 5, 'Runner.Worker'), row(7992, 3704, 6, 'step shell'), row(500, 7992, 7, 'suite')];
  assert.deepEqual(names(descendants([...runner, ...FILE], 720, 820)), ['child', 'grandchild', 'grandchild 2']);
});

test('PACT-525: a stranger below a child is left alone too, though it started after the test file', () => {
  assert.deepEqual(names(descendants([...FILE, row(40, 804, 105, 'stranger'), row(44, 40, 106, 'below it')], 720, 820)), ['child', 'grandchild', 'grandchild 2']);
});

test('PACT-525: a process with no start time is left alone, and one that started in the same instant as its parent is found', () => {
  assert.deepEqual(names(descendants([...FILE, row(48, 720, -1, 'no time'), row(52, 720, 100, 'same instant')], 720, 820)), ['child', 'same instant', 'grandchild', 'grandchild 2']);
});

test('PACT-525: on Unix, where every start reads 0, the children are found; a list without the test file gives none', () => {
  assert.deepEqual(names(descendants(FILE.map(r => ({ ...r, started: 0 })), 720, 820)), ['child', 'grandchild', 'grandchild 2']);
  assert.deepEqual(descendants(FILE.slice(1), 720), []);
});
