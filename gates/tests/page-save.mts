// What the tests of the Scriptorium page share about a save: a setup the page sent, saved by builder/save.mts into a made-up
// home, and the builder.json a page's state gives. The page only sends; the merge is builder/save-core.mts's.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { agentOf, builderWith, keepFolderKeys } from '../../builder/save-core.mts';
import { save } from '../../builder/save.mts';

/** The shells a setup's command runs in here, each with what comes before the command. */
export const SHELLS: [string, string[]][] = process.platform === 'win32'
  ? [['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command']], ['bash', ['-c']]]
  : [['sh', ['-c']]];

/** Save `text`, a setup, into `home` as the agent does; the exit code, and what was printed as one text. */
export function saveSetup(home: string, text: string, ...args: string[]): { code: number, out: string } {
  const file = join(home, 'setup.json');
  mkdirSync(home, { recursive: true });
  writeFileSync(file, text);
  const { code, lines } = save([file, ...args, '--home', home]);
  return { code, out: lines.join('\n') };
}

/** The builder.json a save of `state` writes over `existing`, its text or null; `page` holds the page's builderHalf and buildFiles. */
export const savedBuilder = (page: any, existing: string | null, state: any) => builderWith(existing, page.builderHalf(state), page.buildFiles(state));

/** The files a save of the page's `files` writes over `existing`, the folder's config.json; `page` holds the page's pactKnown. */
export const savedConfig = (page: any, files: any, existing: string | null, changes?: any, touched?: any, settingsTouched?: any) => keepFolderKeys(files, existing, page.pactKnown(), changes, touched, settingsTouched);

/** Write the page's files into `home`, an agent's under ~/.claude and the rest under ~/.pact, with no merge. */
export function writePageFiles(home: string, files: { path: string, text: string }[]): void {
  for (const f of files) {
    const p = join(home, agentOf(f.path) === null ? '.pact' : '.claude', ...f.path.split('/'));
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.text);
  }
}
