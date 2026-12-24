// The dictionary backend: an ONLINE lookup with a BUNDLED OFFLINE fallback.
//
// The renderer never fetches anything itself; it asks the main process over
// IPC. That keeps the network call in one place, with one timeout, one
// user agent and one privacy policy.
//
// The online endpoint is NOT a hard-coded vendor: it is a URL template read
// from the environment. The default (English Wiktionary) needs no account, no
// key and no configuration. A different service only needs
// BIBLEREADER_DICT_URL (plus optionally BIBLEREADER_DICT_KEY).
//
// Environment:
//
//   BIBLEREADER_DICT_URL       URL template; {word} {from} {to} {context} are
//                              substituted. Default: the Wiktionary query API.
//   BIBLEREADER_DICT_KEY       optional API key; sent as the X-API-Key header
//                              only (never in the query string).
//   BIBLEREADER_DICT_TIMEOUT   request timeout in ms (default 4000).
//   BIBLEREADER_DICT_OFFLINE   "1" disables the online lookup entirely.
//   BIBLEREADER_DICT_CONTEXT   "1" sends the verse context with the word.
//   BIBLEREADER_DICT_LABEL     label of the online source shown in the UI.
//   BIBLEREADER_DICT_TARGETS   comma separated target languages the online
//                              source can answer in (default "en").
//
// Privacy: when the online lookup runs, the hovered word leaves the machine
// (and the verse context too, if BIBLEREADER_DICT_CONTEXT=1). Nothing else
// is sent, and the offline glossary is read from disk.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const scripture = require('./scripture.cjs');

const UA = 'BibleReader/0.1 (+https://github.com/el210003/BibleReader)';

const DEFAULT_URL =
  'https://en.wiktionary.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&formatversion=2&redirects=1&titles={word}';
const DEFAULT_LABEL = 'Wiktionary (online)';
const DEFAULT_TIMEOUT = 4000;
const DEFAULT_TARGETS = ['en'];

const DATA_DIR = path.join(__dirname, 'data');

/** The Wiktionary section that holds the definition of a source language. */
const WIKTIONARY_SECTIONS = {
  'zh-Hant': ['Mandarin', 'Chinese'],
  zh: ['Mandarin', 'Chinese'],
  en: ['English'],
  es: ['Spanish'],
  fr: ['French'],
  he: ['Hebrew'],
};

const POS_HEADING =
  /^(noun|verb|adjective|adverb|proper noun|numeral|article|interjection|pronoun|preposition|conjunction|determiner|prefix|suffix|infix|particle|letter|symbol|phrase|proverb|idiom|classifier|participle|adposition|counter)$/i;

function envConfig() {
  const url = process.env.BIBLEREADER_DICT_URL || DEFAULT_URL;
  const timeoutRaw = Number(process.env.BIBLEREADER_DICT_TIMEOUT);
  const targets = (process.env.BIBLEREADER_DICT_TARGETS || DEFAULT_TARGETS.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    url,
    label: process.env.BIBLEREADER_DICT_LABEL || DEFAULT_LABEL,
    key: process.env.BIBLEREADER_DICT_KEY || '',
    timeout: Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : DEFAULT_TIMEOUT,
    offline: process.env.BIBLEREADER_DICT_OFFLINE === '1',
    withContext: process.env.BIBLEREADER_DICT_CONTEXT === '1',
    targets: targets.length ? targets : DEFAULT_TARGETS,
  };
}

/** The languages of the shipped translations. */
function scriptureLanguages() {
  const found = new Set();
  for (const meta of Object.values(scripture.TRANSLATIONS)) {
    if (meta && meta.lang) found.add(meta.lang);
  }
  return [...found];
}

// ---------------------------------------------------------------------------
// The bundled offline glossaries
// ---------------------------------------------------------------------------

const bundleCache = new Map();

function loadBundles() {
  if (bundleCache.size) return [...bundleCache.values()];
  let files = [];
  try {
    files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json.gz'));
  } catch {
    files = [];
  }
  for (const file of files) {
    try {
      const raw = zlib.gunzipSync(fs.readFileSync(path.join(DATA_DIR, file)));
      const json = JSON.parse(raw.toString('utf8'));
      const entries = new Map(json.entries || []);
      bundleCache.set(file.replace(/\.json\.gz$/, ''), { meta: json.meta || {}, entries });
    } catch (e) {
      console.error('[dictionary] cannot load bundle', file, e.message);
    }
  }
  return [...bundleCache.values()];
}

/** Words to try for one hit: the word itself, then sensible variants. */
const ARTICLES = [
  "l'", "le", "la", "les", "d'", "de", "du", "des", "un", "une", "au", "aux",
  "el", "los", "las", "lo", "una", "unos", "unas", "al",
];

function candidatesFor(word) {
  const out = [];
  const push = (s) => {
    if (s && !out.includes(s)) out.push(s);
  };
  push(word);
  push(word.toLowerCase());
  push(word.normalize('NFD').replace(/\p{Diacritic}/gu, ''));
  if (/\p{Script=Han}/u.test(word)) {
    const chars = [...word];
    for (let len = Math.min(chars.length, 4); len >= 1; len--) {
      for (let i = 0; i + len <= chars.length; i++) push(chars.slice(i, i + len).join(''));
    }
    return out;
  }
  // A leading article hides the headword: "l'amour" -> "amour".
  const lower = word.toLowerCase();
  for (const article of ARTICLES) {
    if (lower.startsWith(article) && lower.length > article.length) {
      push(lower.slice(article.length));
      push(word.slice(article.length));
    }
  }
  // A plural often is the only form in the text.
  if (lower.length > 3 && lower.endsWith('s') && !lower.endsWith('ss')) push(lower.slice(0, -1));
  if (lower.length > 4 && lower.endsWith('es')) push(lower.slice(0, -2));
  return out;
}

/**
 * Look the word up in the bundled glossaries for this pair.
 * Returns { bundle, entry } - bundle is null when no glossary covers the pair.
 */
function offlineLookup(word, pair) {
  const bundles = loadBundles().filter(
    (b) => b.meta.from === pair.from && b.meta.to === pair.to
  );
  if (!bundles.length) return { bundle: null, entry: null };
  for (const candidate of candidatesFor(word)) {
    for (const bundle of bundles) {
      const glosses = bundle.entries.get(candidate);
      if (glosses && glosses.length) {
        return {
          bundle,
          entry: { word: candidate, gloss: glosses[0], extra: glosses.slice(1) },
        };
      }
    }
  }
  return { bundle: bundles[0], entry: null };
}

function offlineEntry(entry, bundle, pair) {
  return {
    status: 'entry',
    origin: 'offline',
    word: entry.word,
    gloss: entry.gloss,
    extra: entry.extra && entry.extra.length ? entry.extra : undefined,
    source: `${bundle.meta.label || bundle.meta.id} (offline glossary)`,
    pair,
  };
}

// ---------------------------------------------------------------------------
// The online lookup
// ---------------------------------------------------------------------------

function isCitation(line) {
  return /^\d{3,4}[,\-–]/.test(line) || line.startsWith('⇒') || /^\[\d+\]/.test(line);
}

/** Pull the definition lines out of a Wiktionary plain-text extract. */
function parseWiktionaryExtract(extract, from, word) {
  const names = WIKTIONARY_SECTIONS[from] || [from];
  const lines = extract.split('\n');
  let start = -1;
  for (const name of names) {
    const re = new RegExp(`^==\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*==\\s*$`, 'i');
    start = lines.findIndex((l) => re.test(l.trim()));
    if (start >= 0) break;
  }
  if (start < 0) return [];

  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^==\s*[^=]/.test(lines[i].trim())) {
      end = i;
      break;
    }
  }
  const section = lines.slice(start + 1, end);

  // The definition lives under the first part-of-speech heading.
  const posIdx = section.findIndex((l) => {
    const m = l.trim().match(/^===\s*(.+?)\s*===\s*$/);
    return !!m && POS_HEADING.test(m[1]);
  });
  if (posIdx < 0) return [];

  const defs = [];
  let sawHead = false;
  for (const raw of section.slice(posIdx + 1)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^=+.*=+$/.test(line)) break; // the next subsection
    if (!sawHead) {
      sawHead = true; // the headword line, e.g. "amour m or f (plural amours)"
      continue;
    }
    if (isCitation(line)) continue;
    const def = line.replace(/^\d+\.\s+/, '').trim();
    if (def) defs.push(def);
    if (defs.length >= 3) break;
  }
  void word;
  return defs;
}

const GENERIC_KEYS = ['gloss', 'translation', 'definition', 'meaning', 'text', 'word'];

function firstString(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    for (const v of value) {
      const s = firstString(v);
      if (s) return s;
    }
  }
  return null;
}

/** Accept the common JSON shapes a dictionary service may answer with. */
function parseGenericResponse(json) {
  if (!json) return null;
  if (typeof json === 'string') return { gloss: json.trim() };
  if (Array.isArray(json)) {
    for (const item of json) {
      const r = parseGenericResponse(item);
      if (r) return r;
    }
    return null;
  }
  if (typeof json !== 'object') return null;

  for (const key of GENERIC_KEYS) {
    const s = firstString(json[key]);
    if (s) return { gloss: s };
  }
  for (const key of ['results', 'entries', 'dictionary', 'data', 'definitions']) {
    if (json[key] !== undefined) {
      const r = parseGenericResponse(json[key]);
      if (r) return r;
    }
  }
  return null;
}

function parseOnlineResponse(json, pair, word) {
  const page = json?.query?.pages?.[0];
  if (page && typeof page.extract === 'string') {
    const defs = parseWiktionaryExtract(page.extract, pair.from, word);
    if (!defs.length) return null;
    return { gloss: defs[0], extra: defs.slice(1) };
  }
  if (page && page.missing !== undefined) return null;
  return parseGenericResponse(json);
}

async function fetchJson(url, cfg, externalSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeout);
  try {
    const res = await fetch(url, {
      headers: requestHeaders(cfg),
      signal: combineSignals(controller.signal, externalSignal),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('the endpoint did not answer with JSON');
    }
  } catch (e) {
    if (externalSignal && externalSignal.aborted) {
      const cancelled = new Error('the lookup was cancelled');
      cancelled.name = 'AbortError';
      throw cancelled;
    }
    if (e && (e.name === 'AbortError' || e.name === 'TimeoutError')) {
      throw new Error(`the online dictionary did not answer within ${cfg.timeout} ms`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The headers of the request. The API key travels in the header only: a URL
 * is the one place the key can end up in a log the app does not control.
 */
function requestHeaders(cfg) {
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  if (cfg.key) headers['X-API-Key'] = cfg.key;
  return headers;
}

/** Combine the timeout signal with the caller's (the renderer can cancel). */
function combineSignals(timeoutSignal, externalSignal) {
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeoutSignal, externalSignal]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  timeoutSignal.addEventListener('abort', abort, { once: true });
  externalSignal.addEventListener('abort', abort, { once: true });
  return controller.signal;
}

function buildUrl(word, pair, context, cfg) {
  let url = cfg.url
    .replace(/\{word\}/g, encodeURIComponent(word))
    .replace(/\{from\}/g, encodeURIComponent(pair.from))
    .replace(/\{to\}/g, encodeURIComponent(pair.to));
  if (cfg.withContext && context) url = url.replace(/\{context\}/g, encodeURIComponent(context));
  else url = url.replace(/\{context\}/g, '');
  // The key is NOT put in the query string: it travels in the X-API-Key header.
  return url;
}

/**
 * The online lookup. Returns null for a clean miss (the word is not in the
 * dictionary) and throws for a real failure (network, timeout, bad status).
 */
async function onlineLookup(word, pair, context, cfg, signal) {
  const attempts = [word];
  // Hebrew: the entry may only exist without the niqqud.
  const bare = word.replace(/\p{M}/gu, '');
  if (bare && bare !== word) attempts.push(bare);

  for (const attempt of attempts) {
    const url = buildUrl(attempt, pair, context, cfg);
    const json = await fetchJson(url, cfg, signal); // may throw
    const parsed = parseOnlineResponse(json, pair, attempt);
    if (parsed) return parsed;
  }
  return null;
}

// ---------------------------------------------------------------------------
// The public surface
// ---------------------------------------------------------------------------

/** The pairs the app can serve today. */
function supportedPairs(cfg) {
  const langs = scriptureLanguages();
  const map = new Map();
  const add = (from, to) => map.set(`${from}|${to}`, { from, to });
  if (!cfg.offline) {
    for (const from of langs) for (const to of cfg.targets) add(from, to);
  }
  for (const bundle of loadBundles()) {
    if (bundle.meta.from && bundle.meta.to) add(bundle.meta.from, bundle.meta.to);
  }
  return [...map.values()];
}

function config() {
  const cfg = envConfig();
  const bundled = loadBundles().map((b) => ({ from: b.meta.from, to: b.meta.to }));
  return {
    online: !cfg.offline,
    onlineLabel: cfg.label,
    endpoint: cfg.offline ? null : cfg.url,
    pairs: supportedPairs(cfg),
    bundled,
    timeoutMs: cfg.timeout,
  };
}

/**
 * Look a word up. Order of business:
 *   1. the online source, when it is enabled;
 *   2. on a miss or a failure, the bundled offline glossary;
 *   3. an honest state when neither can answer.
 *
 * `opts.online` replaces the online lookup; the tests use it so they never
 * touch the network.
 */
async function lookup({ word, from, to, context } = {}, opts = {}) {
  const pair = { from: String(from || ''), to: String(to || '') };
  const trimmed = String(word || '').trim();
  const cfg = envConfig();
  const signal = opts.signal;
  const online = opts.online || ((w, p, c, k, s) => onlineLookup(w, p, c, k, s));

  if (!trimmed) {
    return { status: 'notfound', origin: 'offline', word: trimmed, pair, reason: 'no-entry' };
  }

  const offline = offlineLookup(trimmed, pair);

  if (!cfg.offline) {
    try {
      const onlineResult = await online(trimmed, pair, context, cfg, signal);
      if (onlineResult) {
        return {
          status: 'entry',
          origin: 'online',
          word: trimmed,
          gloss: onlineResult.gloss,
          extra: onlineResult.extra && onlineResult.extra.length ? onlineResult.extra : undefined,
          source: cfg.label,
          pair,
        };
      }
      if (offline.entry) return offlineEntry(offline.entry, offline.bundle, pair);
      return { status: 'notfound', origin: 'online', word: trimmed, pair, reason: 'no-entry' };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // The renderer cancelled this lookup: the word changed. Do not answer
      // with the offline glossary either - the answer would be stale.
      if (e && e.name === 'AbortError') {
        return { status: 'error', word: trimmed, pair, message };
      }
      if (offline.entry) return offlineEntry(offline.entry, offline.bundle, pair);
      if (!offline.bundle) {
        return { status: 'unavailable', reason: 'offline-no-bundle', word: trimmed, pair, message };
      }
      return { status: 'error', word: trimmed, pair, message };
    }
  }

  // The online source is switched off: the offline glossary is all there is.
  if (offline.entry) return offlineEntry(offline.entry, offline.bundle, pair);
  if (!offline.bundle) {
    return { status: 'unavailable', reason: 'not-configured', word: trimmed, pair };
  }
  return { status: 'notfound', origin: 'offline', word: trimmed, pair, reason: 'no-entry' };
}

module.exports = {
  lookup,
  config,
  envConfig,
  loadBundles,
  offlineLookup,
  parseWiktionaryExtract,
  parseGenericResponse,
  buildUrl,
  requestHeaders,
};
