import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scrubPayload } from './analytics.js';

test('only the campaign parameters of an address are sent', () => {
  const sent = scrubPayload({
    n: 'pageview',
    d: 'pact.aymandiab.com',
    u: 'https://pact.aymandiab.com/install/?utm_source=news&email=a%40b.c&ref=hn',
    r: 'https://example.com/search?q=private&utm_campaign=launch',
  });
  assert.equal(sent.u, 'https://pact.aymandiab.com/install/?utm_source=news&ref=hn');
  assert.equal(sent.r, 'https://example.com/search?utm_campaign=launch');
});

test('a visit with no page before it is sent without one', () => {
  assert.equal(scrubPayload({ n: 'pageview', d: 'x', u: 'https://pact.aymandiab.com/', r: null }).r, null);
});
