// The dictionary backend in the Electron main process: the online parsing and
// the decision table (online hit, offline fallback, both miss, no network and
// no bundled glossary). The online lookup is faked, so no test touches the
// network.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dictionary = require('../electron/dictionary.cjs');

// A Wiktionary extract in the shape the query API returns it.
const WIKTIONARY_EXTRACT = `
== English ==

=== Etymology ===
From Middle English amor.

=== Noun ===
amor (plural amor)

A strong feeling of affection.

==== Derived terms ====
amorous

== French ==

=== Etymology ===
Inherited from Middle French amour.

=== Noun ===
amour m or f (plural amours)

love
1688, Guy Miège, French-English dictionary:

==== Usage notes ====
Conventionally, amour is grammatically masculine in the singular.

== Spanish ==

=== Noun ===
amor m (plural amores)

love
`;

test('reads the definition out of a Wiktionary extract', () => {
  const defs = dictionary.parseWiktionaryExtract(WIKTIONARY_EXTRACT, 'fr', 'amour');
  assert.deepEqual(defs, ['love']);
  const es = dictionary.parseWiktionaryExtract(WIKTIONARY_EXTRACT, 'es', 'amor');
  assert.deepEqual(es, ['love']);
  const en = dictionary.parseWiktionaryExtract(WIKTIONARY_EXTRACT, 'en', 'amor');
  assert.deepEqual(en, ['A strong feeling of affection.']);
  // a language that is not on the page has no definition
  assert.deepEqual(dictionary.parseWiktionaryExtract(WIKTIONARY_EXTRACT, 'he', 'amor'), []);
});

test('reads the common JSON shapes a dictionary service may answer with', () => {
  assert.deepEqual(dictionary.parseGenericResponse({ gloss: 'love' }), { gloss: 'love' });
  assert.deepEqual(dictionary.parseGenericResponse({ translation: 'amour' }), { gloss: 'amour' });
  assert.deepEqual(dictionary.parseGenericResponse({ results: [{ text: 'love' }] }), { gloss: 'love' });
  assert.deepEqual(
    dictionary.parseGenericResponse({ dictionary: [{ definitions: ['love'] }] }),
    { gloss: 'love' }
  );
  assert.equal(dictionary.parseGenericResponse({ nothing: true }), null);
});

test('the bundled glossaries cover the pairs the app advertises', () => {
  const cfg = dictionary.config();
  const bundled = cfg.bundled.map((p) => `${p.from}->${p.to}`).sort();
  assert.ok(bundled.includes('fr->en'), 'French -> English is bundled');
  assert.ok(bundled.includes('es->en'), 'Spanish -> English is bundled');
  assert.ok(bundled.includes('en->en'), 'English -> English is bundled');
  assert.ok(bundled.includes('zh-Hant->en'), 'Chinese -> English is bundled');
  assert.ok(
    !bundled.some((p) => p.startsWith('he->')),
    'Hebrew has no bundled glossary, and the report says so'
  );
});

test('an online hit is an online entry', async () => {
  const res = await dictionary.lookup(
    { word: 'amour', from: 'fr', to: 'en' },
    { online: async () => ({ gloss: 'love (online)', extra: ['a second sense'] }) }
  );
  assert.equal(res.status, 'entry');
  assert.equal(res.origin, 'online');
  assert.equal(res.gloss, 'love (online)');
  assert.deepEqual(res.extra, ['a second sense']);
  assert.match(res.source, /online/i);
});

test('an online miss falls back to the bundled glossary', async () => {
  const res = await dictionary.lookup(
    { word: 'amour', from: 'fr', to: 'en' },
    { online: async () => null }
  );
  assert.equal(res.status, 'entry');
  assert.equal(res.origin, 'offline');
  assert.ok(res.gloss.length > 0);
  assert.match(res.source, /offline/i);
});

test('a word in neither source is not found', async () => {
  const res = await dictionary.lookup(
    { word: 'zzyzx', from: 'fr', to: 'en' },
    { online: async () => null }
  );
  assert.equal(res.status, 'notfound');
  assert.equal(res.reason, 'no-entry');
});

test('a failing online lookup falls back to the bundled glossary', async () => {
  const res = await dictionary.lookup(
    { word: 'amor', from: 'es', to: 'en' },
    {
      online: async () => {
        throw new Error('the endpoint is down');
      },
    }
  );
  assert.equal(res.status, 'entry');
  assert.equal(res.origin, 'offline');
  assert.ok(res.gloss.length > 0);
});

test('without a network and without a bundle the answer is honest', async () => {
  const res = await dictionary.lookup(
    { word: 'אֱלֹהִים', from: 'he', to: 'en' },
    {
      online: async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      },
    }
  );
  assert.equal(res.status, 'unavailable');
  assert.equal(res.reason, 'offline-no-bundle');
  assert.match(res.message, /ENOTFOUND/);
});

test('with the online source switched off the offline glossary answers', async () => {
  const before = process.env.BIBLEREADER_DICT_OFFLINE;
  process.env.BIBLEREADER_DICT_OFFLINE = '1';
  try {
    const hit = await dictionary.lookup(
      { word: 'love', from: 'en', to: 'en' },
      {
        online: async () => {
          throw new Error('the online source must not be called');
        },
      }
    );
    assert.equal(hit.status, 'entry');
    assert.equal(hit.origin, 'offline');

    const miss = await dictionary.lookup(
      { word: 'zzyzx', from: 'en', to: 'en' },
      { online: async () => null }
    );
    assert.equal(miss.status, 'notfound');

    const noBundle = await dictionary.lookup(
      { word: 'אֱלֹהִים', from: 'he', to: 'en' },
      { online: async () => null }
    );
    assert.equal(noBundle.status, 'unavailable');
    assert.equal(noBundle.reason, 'not-configured');
  } finally {
    if (before === undefined) delete process.env.BIBLEREADER_DICT_OFFLINE;
    else process.env.BIBLEREADER_DICT_OFFLINE = before;
  }
});

test('the offline glossary answers for Chinese, character by character', async () => {
  const res = await dictionary.lookup(
    { word: '愛', from: 'zh-Hant', to: 'en' },
    { online: async () => null }
  );
  assert.equal(res.status, 'entry');
  assert.equal(res.origin, 'offline');
  assert.ok(res.gloss.length > 0);
});

test('the config reports the endpoint, the timeout and the pairs', () => {
  const cfg = dictionary.config();
  assert.equal(cfg.online, true);
  assert.equal(cfg.timeoutMs > 0, true);
  assert.ok(cfg.endpoint.includes('wiktionary.org'));
  assert.ok(cfg.pairs.some((p) => p.from === 'he' && p.to === 'en'));
  assert.ok(cfg.pairs.some((p) => p.from === 'zh-Hant' && p.to === 'en'));
});

test('the API key travels in the header, never in the query string', () => {
  const cfg = {
    url: 'https://example.test/dict?w={word}&lang={from}',
    key: 'super-secret-key',
    withContext: false,
    timeout: 1000,
  };
  const url = dictionary.buildUrl('love', { from: 'en', to: 'en' }, '', cfg);
  assert.equal(url.includes('super-secret-key'), false, 'the key leaked into the URL');
  assert.equal(/[?&]key=/.test(url), false, 'the key leaked into the query string');
  assert.equal(url.includes('love'), true);
  assert.equal(dictionary.requestHeaders(cfg)['X-API-Key'], 'super-secret-key');
});

test('a cancelled lookup aborts the upstream request', async () => {
  const controller = new AbortController();
  let aborted = false;
  const pending = dictionary.lookup(
    { word: 'love', from: 'en', to: 'en' },
    {
      online: (word, pair, ctx, cfg, signal) =>
        new Promise((resolve, reject) => {
          signal?.addEventListener('abort', () => {
            aborted = true;
            const err = new Error('the lookup was cancelled');
            err.name = 'AbortError';
            reject(err);
          });
        }),
      signal: controller.signal,
    }
  );
  await new Promise((r) => setTimeout(r, 10));
  controller.abort();
  const res = await pending;
  assert.equal(aborted, true, 'the upstream request was not aborted');
  assert.equal(res.status, 'error');
  assert.match(res.message, /cancelled/);
});
