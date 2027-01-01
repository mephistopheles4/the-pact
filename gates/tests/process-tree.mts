// The walk hang-watch.mts makes down the system's list of processes, kept apart from it so a test can hand it a made-up list
// (PACT-525): importing hang-watch.mts itself starts the watch.

/** One process. `started` counts up with time, in any unit: -1 when the system gave none, and 0 for all on Unix. */
export type Row = { pid: number; parent: number; started: number; command: string };

/**
 * Every process under `root`, parents first, but `lister`, the one that made the list. A process whose parent has ended is not
 * found.
 *
 * Windows keeps a process's parent id after that parent ends, and gives the id to a new process. So a row that started before
 * the process that holds its parent id is a stranger, and neither it nor anything below it is found. On a GitHub runner the
 * runner's own programs hang below such a row. On Unix a process whose parent ends gets a new, live parent, so the start times
 * there are all the same.
 */
export function descendants(rows: Row[], root: number, lister?: number): Row[] {
  const top = rows.find(row => row.pid === root);
  if (!top) return [];
  const found = [top];
  for (const parent of found) {
    for (const row of rows) {
      if (row.parent !== parent.pid || row.started < parent.started || row.pid === lister || found.some(one => one.pid === row.pid)) continue;
      found.push(row);
    }
  }
  return found.slice(1);
}
