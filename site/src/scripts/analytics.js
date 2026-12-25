// Visits are counted with Plausible. This is the only file that starts it or sends to it.
import { init, track } from '@plausible-analytics/tracker';
import { scrubPayload } from './payload.mts';

const HOST = 'pact.aymandiab.com';

// Only the live site counts: a local or preview address sends nothing.
const live = globalThis.location?.hostname === HOST;
if (live) init({ domain: HOST, transformRequest: scrubPayload });

/** Counts an action. Plausible shows it once a goal with the same name exists there. */
export const count = name => {
  if (live) track(name, {});
};
