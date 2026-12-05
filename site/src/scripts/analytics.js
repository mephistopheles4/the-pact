// Visits are counted with Plausible. This is the only file that starts it or sends to it.
import { init, track } from '@plausible-analytics/tracker';

const HOST = 'pact.aymandiab.com';

// The parameters Plausible reads to say where a visit came from. Anything else in an address is left out of what is sent.
const KEPT = new Set(['ref', 'source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']);

// With no page before it, a visit has null for that address, which comes back as it is.
function scrub(href) {
  if (!URL.canParse(href)) return href;
  const url = new URL(href);
  for (const key of [...url.searchParams.keys()]) if (!KEPT.has(key)) url.searchParams.delete(key);
  url.hash = '';
  return url.href;
}

/** What the tracker is about to send, with the page's address and the one before it scrubbed. */
export const scrubPayload = payload => ({ ...payload, u: scrub(payload.u), r: scrub(payload.r) });

// Only the live site counts: a local or preview address sends nothing.
const live = globalThis.location?.hostname === HOST;
if (live) init({ domain: HOST, transformRequest: scrubPayload });

/** Counts an action. Plausible shows it once a goal with the same name exists there. */
export const count = name => {
  if (live) track(name, {});
};
