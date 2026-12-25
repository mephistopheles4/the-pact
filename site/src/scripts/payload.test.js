import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scrubPayload } from './payload.mts';

test('only the campaign parameters of an address are sent', () => {
  const kept = 'ref=hn&source=a&utm_source=b&utm_medium=c&utm_campaign=d&utm_content=e&utm_term=f';
  const sent = scrubPayload({
    n: 'pageview',
    d: 'pact.aymandiab.com',
    u: `https://pact.aymandiab.com/install/?email=a%40b.c&${kept}#private`,
    r: 'https://example.com/search?q=private&utm_campaign=launch',
  });
  assert.deepEqual(sent, {
    n: 'pageview',
    d: 'pact.aymandiab.com',
    u: `https://pact.aymandiab.com/install/?${kept}`,
    r: 'https://example.com/search?utm_campaign=launch',
  });
});

test('a visit with no page before it keeps null for that address', () => {
  assert.equal(scrubPayload({ u: 'https://pact.aymandiab.com/', r: null }).r, null);
});
