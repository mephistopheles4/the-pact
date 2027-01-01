// The test files that may start a program (PACT-517): reads program-files.txt, which the lint beside it and
// the run-time hook (gates/tests/program-starts.mts) share. Importing this touches no file.

export const LIST = 'gates/testlint/program-files.txt';
/** The systems a line may name, by the word it uses. */
const SYSTEMS: Record<string, string> = { windows: 'win32', macos: 'darwin' };

/** File name to the systems its line names; none means every system. */
export type ProgramFiles = Map<string, string[]>;

/** The list's lines: `<test file>`, or `<test file> windows`, `macos` or both where it starts a program only there. */
export function parseProgramFiles(text: string): ProgramFiles {
  const list: ProgramFiles = new Map();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (line === '' || line.startsWith('#')) continue;
    const [file, ...words] = line.split(' ');
    const wrong = !/^[\w.-]+\.test\.m[jt]s$/.test(file) || words.some(w => !Object.hasOwn(SYSTEMS, w)) ? 'not "<test file>" with "windows" or "macos" after it' : list.has(file) ? 'a file already listed' : null;
    if (wrong) throw new Error(`${LIST} line ${i + 1}: ${wrong}\nNEXT: write one test file name to a line, once, with a system only where it starts a program on that system alone`);
    list.set(file, words.map(w => SYSTEMS[w]));
  }
  return list;
}

export const mayStart = (list: ProgramFiles, file: string, platform: string) => {
  const systems = list.get(file);
  return systems !== undefined && (systems.length === 0 || systems.includes(platform));
};

/** What to print when `file` started `program` and may not. */
export const refusal = (file: string, program: string) =>
  `${file} started a program (${program}), and is not on ${LIST} for this system\nNEXT: hand the code a stand-in for the program, in this process; if the test is about the program itself, put it in a file that is on the list. If the file is listed for other systems only, correct its line`;

/** What is wrong with a file at its end: the programs it may not start, or a line it no longer needs. */
export function allProblems({ list, file, platform, full, started }: { list: ProgramFiles; file: string; platform: string; full: boolean; started: string[] }): string[] {
  if (!mayStart(list, file, platform)) return started.length ? [refusal(file, [...new Set(started)].join(', '))] : [];
  // A start can depend on the system, so one system judges each line: Linux, or each that the line names.
  const judged = list.get(file)?.length ? true : platform === 'linux';
  return full && judged && !started.length ? [`${file} is on ${LIST} and started no program\nNEXT: take its line off the list; if it starts a program on another system, name only that system on its line`] : [];
}
