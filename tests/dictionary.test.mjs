// The dictionary provider layer: the pair list, the registry and the tooltip
// state machine. Everything here runs offline, with fake providers.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStubProvider,
  dictTargets,
  listProviders,
  pairAvailable,
  registerProvider,
  scriptureLanguages,
  unregisterProvider,
  DictionaryController,
} from '../src/dictionary.ts';

const PAIR_EN = { from: 'en', to: 'en' };

const CATALOG = {
  translations: {
    CUV: { name: 'CUV', lang: 'zh-Hant', voices: [], defaultVoice: '' },
    CUNP: { name: 'CUNP', lang: 'zh-Hant', voices: [], defaultVoice: '' },
    WLC: { name: 'WLC', lang: 'he', dir: 'rtl', voices: [], defaultVoice: '' },
    DHNT: { name: 'DHNT', lang: 'he', dir: 'rtl', voices: [], defaultVoice: '' },
    WEB: { name: 'WEB', lang: 'en', voices: [], defaultVoice: '' },
    RV1960: { name: 'RV1960', lang: 'es', voices: [], defaultVoice: '' },
    FRLSG: { name: 'FRLSG', lang: 'fr', voices: [], defaultVoice: '' },
  },
};

async function withProvider(provider, fn) {
  registerProvider(provider);
  try {
    return await fn();
  } finally {
    unregisterProvider(provider.id);
  }
}

test('the scripture languages come from the catalogue', () => {
  assert.deepEqual(scriptureLanguages(CATALOG), ['zh-Hant', 'en', 'es', 'fr', 'he']);
  assert.deepEqual(scriptureLanguages(null), []);
});

test('the targets are the catalogue languages, in their own words', async () => {
  const langs = scriptureLanguages(CATALOG);
  const targets = dictTargets(langs, 'zh-Hant');
  assert.deepEqual(targets.map((t) => t.lang), ['zh-Hant', 'en', 'es', 'fr', 'he']);
  assert.equal(targets[1].label, 'English');
  assert.equal(targets[0].label, '繁體中文');
  assert.equal(targets[4].label, 'עברית');
  assert.deepEqual(targets[1].pair, { from: 'zh-Hant', to: 'en' });
});

test('a language without a provider is reported as unavailable', async () => {
  const partial = {
    id: 'test-partial',
    label: 'partial',
    pairs: [{ from: 'en', to: 'en' }],
    async lookup() {
      return { kind: 'notfound' };
    },
  };
  await withProvider(partial, async () => {
    const targets = dictTargets(scriptureLanguages(CATALOG), 'en');
    assert.equal(targets.find((t) => t.lang === 'en').available, true);
    for (const lang of ['zh-Hant', 'es', 'fr', 'he']) {
      const t = targets.find((x) => x.lang === lang);
      assert.equal(t.available, false, `${lang} should not be available`);
      assert.equal(pairAvailable(t.pair), false);
    }
  });
});

test('the stub provider covers every scripture language and says no data', async () => {
  const stub = createStubProvider(scriptureLanguages(CATALOG));
  assert.equal(stub.pairs.length, 25);
  const res = await stub.lookup('love', PAIR_EN);
  assert.equal(res.kind, 'notfound');
  assert.equal(res.reason, 'no-data');
});

test('registering a provider twice replaces it', () => {
  const a = { id: 'dup', label: 'a', pairs: [], async lookup() { return { kind: 'notfound' }; } };
  const b = { id: 'dup', label: 'b', pairs: [], async lookup() { return { kind: 'notfound' }; } };
  registerProvider(a);
  registerProvider(b);
  assert.equal(listProviders().filter((p) => p.id === 'dup').length, 1);
  assert.equal(listProviders().find((p) => p.id === 'dup').label, 'b');
  unregisterProvider('dup');
});

test('the tooltip goes from loading to an entry', async () => {
  const provider = {
    id: 'test-entry',
    label: 'entry',
    pairs: [PAIR_EN],
    async lookup(word, pair) {
      return { kind: 'entry', entry: { word, gloss: 'a strong feeling', pair, source: 'fake' } };
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const seen = [];
    ctrl.subscribe((s) => seen.push(s));
    await ctrl.request('love', PAIR_EN);
    assert.deepEqual(seen.map((s) => s.kind), ['loading', 'entry']);
    assert.equal(seen[1].entry.gloss, 'a strong feeling');
    assert.equal(seen[1].entry.word, 'love');
  });
});

test('the tooltip goes from loading to not found', async () => {
  const provider = {
    id: 'test-miss',
    label: 'miss',
    pairs: [PAIR_EN],
    async lookup() {
      return { kind: 'notfound', reason: 'no-entry' };
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const seen = [];
    ctrl.subscribe((s) => seen.push(s));
    await ctrl.request('zzz', PAIR_EN);
    assert.deepEqual(seen.map((s) => s.kind), ['loading', 'notfound']);
    assert.equal(seen[1].reason, 'no-entry');
  });
});

test('the tooltip goes from loading to an error', async () => {
  const provider = {
    id: 'test-error',
    label: 'error',
    pairs: [PAIR_EN],
    async lookup() {
      throw new Error('the endpoint is down');
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const seen = [];
    ctrl.subscribe((s) => seen.push(s));
    await ctrl.request('love', PAIR_EN);
    assert.deepEqual(seen.map((s) => s.kind), ['loading', 'error']);
    assert.equal(seen[1].message, 'the endpoint is down');
  });
});

test('a pair with no provider is unavailable, not broken', async () => {
  const ctrl = new DictionaryController();
  const seen = [];
  ctrl.subscribe((s) => seen.push(s));
  await ctrl.request('love', { from: 'he', to: 'zh-Hant' });
  assert.deepEqual(seen.map((s) => s.kind), ['unavailable']);
  assert.equal(seen[0].reason, 'no-provider');
});

test('a stale answer is never painted', async () => {
  const provider = {
    id: 'test-stale',
    label: 'stale',
    pairs: [PAIR_EN],
    async lookup(word, pair) {
      await new Promise((r) => setTimeout(r, word === 'slow' ? 60 : 5));
      return { kind: 'entry', entry: { word, gloss: word === 'slow' ? 'STALE' : 'fresh', pair } };
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const seen = [];
    ctrl.subscribe((s) => seen.push(s));
    const first = ctrl.request('slow', PAIR_EN);
    await new Promise((r) => setTimeout(r, 1));
    const second = ctrl.request('fast', PAIR_EN);
    await Promise.all([first, second]);
    assert.ok(!seen.some((s) => s.kind === 'entry' && s.entry.gloss === 'STALE'));
    const last = seen[seen.length - 1];
    assert.equal(last.kind, 'entry');
    assert.equal(last.entry.gloss, 'fresh');
    assert.equal(last.entry.word, 'fast');
  });
});

test('a new request aborts the lookup that is still in flight', async () => {
  let aborted = false;
  const provider = {
    id: 'test-abort',
    label: 'abort',
    pairs: [PAIR_EN],
    async lookup(word, pair, signal) {
      signal?.addEventListener('abort', () => {
        aborted = true;
      });
      await new Promise((r) => setTimeout(r, 30));
      return { kind: 'entry', entry: { word, gloss: 'g', pair } };
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const first = ctrl.request('one', PAIR_EN);
    await new Promise((r) => setTimeout(r, 1));
    const second = ctrl.request('two', PAIR_EN);
    await Promise.all([first, second]);
    assert.equal(aborted, true);
  });
});

test('cancelling goes back to idle', async () => {
  const provider = {
    id: 'test-cancel',
    label: 'cancel',
    pairs: [PAIR_EN],
    async lookup(word, pair) {
      await new Promise((r) => setTimeout(r, 20));
      return { kind: 'entry', entry: { word, gloss: 'g', pair } };
    },
  };
  await withProvider(provider, async () => {
    const ctrl = new DictionaryController();
    const seen = [];
    ctrl.subscribe((s) => seen.push(s));
    const p = ctrl.request('love', PAIR_EN);
    ctrl.cancel();
    await p;
    assert.equal(seen[seen.length - 1].kind, 'idle');
  });
});
