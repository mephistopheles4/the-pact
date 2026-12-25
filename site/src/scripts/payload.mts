// What a visit may say. It imports no package, so its test runs with nothing installed.

// The parameters Plausible reads to say where a visit came from. Anything else in an address is left out of what is sent.
const KEPT = new Set(['ref', 'source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']);

// With no page before it, a visit has null for that address, which comes back as it is.
function scrub(href: string | null) {
  if (href === null || !URL.canParse(href)) return href;
  const url = new URL(href);
  for (const key of [...url.searchParams.keys()]) if (!KEPT.has(key)) url.searchParams.delete(key);
  url.hash = '';
  return url.href;
}

/** What the tracker is about to send, with the page's address and the one before it scrubbed. */
export const scrubPayload = (payload: any) => ({ ...payload, u: scrub(payload.u), r: scrub(payload.r) });
