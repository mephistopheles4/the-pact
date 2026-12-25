// The install's decision modules as one `core` object, for the tests: a test
// names a decision, whichever gates/install-*.mts holds it. The install itself
// names the module it needs. Two modules exporting one name would hide one of
// them here, so that throws.
import * as antigravity from '../install-antigravity.mts';
import * as backup from '../install-backup.mts';
import * as codex from '../install-codex.mts';
import * as base from '../install-core.mts';
import * as files from '../install-files.mts';
import * as guard from '../install-guard.mts';
import * as hooks from '../install-hooks.mts';
import * as identity from '../install-identity-core.mts';
import * as json from '../install-json.mts';
import * as list from '../install-list.mts';
import * as renders from '../install-renders.mts';
import * as request from '../install-request.mts';
import * as settings from '../install-settings.mts';

export const core = { ...base, ...request, ...renders, ...files, ...json, ...settings, ...hooks, ...guard, ...identity, ...codex, ...antigravity, ...backup, ...list };

const names = [base, request, renders, files, json, settings, hooks, guard, identity, codex, antigravity, backup, list].flatMap(m => Object.keys(m));
if (names.length !== Object.keys(core).length) throw new Error(`two install modules export ${names.filter((n, i) => names.indexOf(n) !== i).join(', ')}`);
