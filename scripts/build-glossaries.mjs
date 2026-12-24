#!/usr/bin/env node
//
// Rebuilds the bundled OFFLINE glossaries that ship in electron/data/.
//
// ---------------------------------------------------------------------------
// Sources and licences (each bundled file keeps its own licence next to it;
// see LICENSES.md at the repo root for the full attribution table).
//
//   zh-Hant -> en : CC-CEDICT 1.0            CC BY-SA 4.0
//               https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz
//   fr      -> en : FreeDict fra-eng 0.4.1   per-dictionary licence (GPL-2.0), see the
//               COPYING file of the dictionary, fetched from
//               https://raw.githubusercontent.com/freedict/fd-dictionaries/d19813107a6d3016256376f01fa8e5f1f9f92cb2/fra-eng/
//               (the commit that published 0.4.1; the release page is
//               https://download.freedict.org/dictionaries/fra-eng/0.4.1/)
//   es      -> en : FreeDict spa-eng 0.3.1   per-dictionary licence (GPL-2.0), see the
//               COPYING file of the dictionary, fetched from
//               https://raw.githubusercontent.com/freedict/fd-dictionaries/f1df87f65074c8014814b2aa99530a1d643d1179/spa-eng/
//               (the last change to spa-eng; the release page is
//               https://download.freedict.org/dictionaries/spa-eng/0.3.1/)
//   en      -> en : WordNet 3.0 (definitions) Princeton University licence
//               https://wordnetcode.princeton.edu/3.0/
//
// The CC BY-SA 4.0 / GPL-2.0 / Princeton obligations attach to the DATA FILES
// only. The application code around them is MIT (see LICENSE) and is not
// covered by those licences; the data files are shipped as separate works
// with their own licence and attribution files.
//
// The vocabulary list is the vocabulary of the Bible itself: this script
// downloads every chapter of the matching bolls.life translation and keeps
// only the words that actually occur there, so the bundled subset stays small
// (~10-20k entries per language instead of the full 120k+ entry source).
//
// Usage:
//   node scripts/build-glossaries.mjs                 # rebuild every bundle
//   node scripts/build-glossaries.mjs --langs=fr,es   # rebuild a subset
//   node scripts/build-glossaries.mjs --force         # ignore the download cache
//
// Downloads are cached under .cache/glossary/ (git-ignored), so a rerun is
// cheap and reproducible.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const DATA_DIR = path.join(ROOT, 'electron', 'data');
const CACHE_DIR = path.join(ROOT, '.cache', 'glossary');

// The app's own text normaliser, so the vocabulary matches exactly what the
// reader shows on screen (the CUV chapters arrive character-spaced).
const scripture = require('../electron/scripture.cjs');

const UA = 'BibleReader-glossary-builder/1.0 (+https://github.com/el210003/BibleReader)';

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : dflt;
};
const FORCE = argv.includes('--force');
const LANGS = arg('langs', 'zh-Hant,fr,es,en')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// ---------------------------------------------------------------------------
// Source definitions
// ---------------------------------------------------------------------------

// The FreeDict sources are pinned to a commit of fd-dictionaries, so a rebuild
// takes the same bytes every time and the attribution can name the exact
// upstream state the subset was cut from. Both pinned commits carry the same
// file content as the official release archives (fra-eng 0.4.1, spa-eng 0.3.1).
const FREEDICT_COMMIT = {
  fr: 'd19813107a6d3016256376f01fa8e5f1f9f92cb2',
  es: 'f1df87f65074c8014814b2aa99530a1d643d1179',
};
/** The dictionary directory in fd-dictionaries (fra-eng, not fr). */
const FREEDICT_DIR = { fr: 'fra-eng', es: 'spa-eng' };
const FREEDICT_RAW = (lang, file) =>
  `https://raw.githubusercontent.com/freedict/fd-dictionaries/${FREEDICT_COMMIT[lang]}/${FREEDICT_DIR[lang]}/${file}`;

const SOURCES = {
  'zh-Hant': {
    id: 'cc-cedict-zh-hant-en',
    kind: 'cedict',
    translation: 'CUV',
    from: 'zh-Hant',
    to: 'en',
    label: 'CC-CEDICT',
    source: 'CC-CEDICT 1.0 (MDBG)',
    sourceUrl: 'https://www.mdbg.net/chinese/dictionary?page=cc-cedict',
    download: 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz',
    /** where the licence notice that ships with the bundle is fetched from */
    noticeUrl: 'https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt',
    license: 'CC BY-SA 4.0',
    attribution:
      'CC-CEDICT (Community Chinese-English dictionary), published by MDBG. ' +
      'Copyright (C) 1997-1998 Paul Andrew Denisowski and contributors. ' +
      'Licensed under the Creative Commons Attribution-ShareAlike 4.0 International ' +
      'License (CC BY-SA 4.0), https://creativecommons.org/licenses/by-sa/4.0/. ' +
      'The bundled subset is derived from CC-CEDICT and is itself CC BY-SA 4.0; the ' +
      'legal code (https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt) ' +
      'travels with the data in cc-cedict-zh-hant-en.LICENSE.txt.',
  },
  fr: {
    id: 'freedict-fra-eng',
    kind: 'freedict',
    translation: 'FRLSG',
    from: 'fr',
    to: 'en',
    label: 'FreeDict fra-eng',
    source: 'FreeDict fra-eng 0.4.1',
    sourceUrl: 'https://download.freedict.org/dictionaries/fra-eng/0.4.1/',
    download: FREEDICT_RAW('fr', 'fra-eng.tei'),
    noticeUrl: FREEDICT_RAW('fr', 'COPYING'),
    authorsUrl: FREEDICT_RAW('fr', 'AUTHORS'),
    license: 'GPL-2.0-or-later (per-dictionary COPYING file)',
    attribution:
      'FreeDict fra-eng 0.4.1, from the FreeDict project. Copyright (C) the FreeDict ' +
      'authors and the original dictionary authors; see the AUTHORS file of the ' +
      'dictionary (reproduced in freedict-fra-eng.LICENSE.txt). The bundled subset is ' +
      'derived from fra-eng and keeps the dictionary licence (GPL-2.0-or-later), which ' +
      'is reproduced verbatim in freedict-fra-eng.LICENSE.txt.',
  },
  es: {
    id: 'freedict-spa-eng',
    kind: 'freedict',
    translation: 'RV1960',
    from: 'es',
    to: 'en',
    label: 'FreeDict spa-eng',
    source: 'FreeDict spa-eng 0.3.1',
    sourceUrl: 'https://download.freedict.org/dictionaries/spa-eng/0.3.1/',
    download: FREEDICT_RAW('es', 'spa-eng.tei'),
    noticeUrl: FREEDICT_RAW('es', 'COPYING'),
    authorsUrl: FREEDICT_RAW('es', 'AUTHORS'),
    license: 'GPL-2.0-or-later (per-dictionary COPYING file)',
    attribution:
      'FreeDict spa-eng 0.3.1, from the FreeDict project. Copyright (C) the FreeDict ' +
      'authors and the original dictionary authors; see the AUTHORS file of the ' +
      'dictionary (reproduced in freedict-spa-eng.LICENSE.txt). The bundled subset is ' +
      'derived from spa-eng and keeps the dictionary licence (GPL-2.0-or-later), which ' +
      'is reproduced verbatim in freedict-spa-eng.LICENSE.txt.',
  },
  en: {
    id: 'wordnet-3-0-en-en',
    kind: 'wordnet',
    translation: 'WEB',
    from: 'en',
    to: 'en',
    label: 'WordNet 3.0',
    source: 'WordNet 3.0 (Princeton University)',
    sourceUrl: 'https://wordnetcode.princeton.edu/3.0/',
    download: 'https://wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz',
    noticeUrl: 'https://wordnetcode.princeton.edu/3.0/LICENSE',
    license: 'Princeton University WordNet licence',
    attribution:
      'WordNet 3.0, Copyright 2006 by Princeton University. All rights reserved. ' +
      'WordNet is being provided by Princeton University under the licence ' +
      'reproduced verbatim in wordnet-3-0-en-en.LICENSE.txt (next to this file). ' +
      'The bundled subset consists of definitions extracted from the WordNet 3.0 ' +
      'database files.',
  },
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const log = (...a) => console.log('[glossary]', ...a);
const ensureDir = (p) => fs.mkdirSync(p, { recursive: true });

/** The sha256 of a file, so the provenance of a bundle can be recorded. */
function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function cachePath(name) {
  return path.join(CACHE_DIR, name);
}

async function download(url, dest, { binary = true } = {}) {
  const cached = cachePath(dest);
  if (!FORCE && fs.existsSync(cached)) return cached;
  log('downloading', url);
  ensureDir(path.dirname(cached));
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} -> ${res.status} ${res.statusText}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cached, buf);
  void binary;
  return cached;
}

async function downloadText(url, dest) {
  const p = await download(url, dest);
  return fs.readFileSync(p, 'utf8');
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const HAN_RE = /\p{Script=Han}/u;

function stripDiacritics(s) {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

/** Split a scripture passage into lookup tokens for a Latin-script language. */
function latinTokens(text) {
  const out = [];
  const re = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
  let m;
  while ((m = re.exec(text))) out.push(m[0].toLowerCase());
  return out;
}

/** Chinese has no spaces: the lookup unit is the character. */
function hanTokens(text) {
  const out = [];
  for (const ch of text) if (HAN_RE.test(ch)) out.push(ch);
  return out;
}

// ---------------------------------------------------------------------------
// Vocabulary: the words that actually occur in the Bible
// ---------------------------------------------------------------------------

/**
 * Downloads every chapter of a bolls.life translation and returns the distinct
 * tokens. The raw chapter list is cached so a rerun does not re-hit the API.
 */
async function bibleVocabulary(translation) {
  const cached = cachePath(`vocab-${translation}.json`);
  if (!FORCE && fs.existsSync(cached)) {
    const raw = JSON.parse(fs.readFileSync(cached, 'utf8'));
    log(`vocabulary ${translation}: ${raw.tokens.length} tokens (cached)`);
    return raw;
  }

  const booksRes = await fetch(`https://bolls.life/get-books/${translation}/`, {
    headers: { 'User-Agent': UA },
  });
  if (!booksRes.ok) throw new Error(`books ${translation} -> ${booksRes.status}`);
  const books = (await booksRes.json()).filter((b) => b.bookid >= 1 && b.bookid <= 66);

  const wanted = [];
  for (const b of books) for (let c = 1; c <= b.chapters; c++) wanted.push(`${b.bookid}/${c}`);
  log(`vocabulary ${translation}: fetching ${wanted.length} chapters`);

  // Resumable: every fetched chapter is remembered, so a 429 in the middle of
  // the run does not throw the whole download away.
  const partialFile = cachePath(`vocab-${translation}.partial.json`);
  const done = new Map();
  if (!FORCE && fs.existsSync(partialFile)) {
    for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(partialFile, 'utf8')))) done.set(k, v);
    log(`  resuming with ${done.size} chapters already fetched`);
  }
  const pending = wanted.filter((k) => !done.has(k));

  let fetched = 0;
  const flush = () => {
    ensureDir(CACHE_DIR);
    fs.writeFileSync(partialFile, JSON.stringify(Object.fromEntries(done)));
  };

  const fetchChapter = async (key) => {
    const [book, chapter] = key.split('/');
    const url = `https://bolls.life/get-text/${translation}/${book}/${chapter}/`;
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': UA } });
        if (res.status === 429) {
          await new Promise((r) => setTimeout(r, 3000 * attempt));
          continue;
        }
        if (!res.ok) throw new Error(`status ${res.status}`);
        const rows = await res.json();
        const toks = [];
        for (const row of rows) {
          const text = scripture.normalizeText(scripture.stripHtml(row.text)).text;
          for (const tok of latinTokens(text)) toks.push(tok);
          for (const tok of hanTokens(text)) toks.push(tok);
        }
        done.set(key, toks);
        fetched++;
        if (fetched % 100 === 0) {
          log(`  ${translation}: ${fetched}/${pending.length} chapters`);
          flush();
        }
        return;
      } catch (e) {
        if (attempt === 8) throw e;
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  };

  // bolls.life rate-limits aggressively; stay polite.
  await mapLimit(pending, 3, async (key) => {
    await fetchChapter(key);
    await new Promise((r) => setTimeout(r, 120));
  });
  flush();

  const tokens = new Set();
  for (const toks of done.values()) for (const t of toks) tokens.add(t);
  const out = { translation, tokens: [...tokens].sort() };
  ensureDir(CACHE_DIR);
  fs.writeFileSync(cached, JSON.stringify(out));
  log(`vocabulary ${translation}: ${out.tokens.length} distinct tokens`);
  return out;
}

// ---------------------------------------------------------------------------
// CC-CEDICT (zh-Hant -> en)
// ---------------------------------------------------------------------------

function parseCedict(text, bibleChars, maxLen = 1) {
  const entries = new Map();
  const header = [];
  let seenHeader = false;

  for (const line of text.split('\n')) {
    if (line.startsWith('#')) {
      if (!seenHeader) header.push(line);
      continue;
    }
    seenHeader = true;
    if (!line.trim()) continue;
    // Traditional Simplified [pinyin] /def1/def2/
    const slash = line.indexOf(' /');
    if (slash < 0) continue;
    const head = line.slice(0, slash);
    const defs = line
      .slice(slash + 2)
      .replace(/\/$/, '')
      .split('/')
      .map((d) => d.trim())
      .filter(Boolean);
    if (!defs.length) continue;

    const headParts = head.split(/\s+/);
    const trad = headParts[0];
    const simp = headParts[1] ?? trad;
    if (!trad) continue;
    if (!HAN_RE.test(trad)) continue;
    if ([...trad].length > maxLen) continue;
    // Keep only entries whose characters occur in the Bible text.
    let inBible = true;
    for (const ch of trad) if (!bibleChars.has(ch)) { inBible = false; break; }
    if (!inBible) continue;

    const pinyin = headParts.slice(2).join(' ');
    const record = { gloss: defs.join('; '), extra: [], simp };
    if (pinyin) record.extra.push(pinyin);
    if (!entries.has(trad)) entries.set(trad, record);
  }

  // Index the simplified spelling too, but never over a real traditional headword.
  for (const [trad, rec] of [...entries]) {
    if (rec.simp && rec.simp !== trad && !entries.has(rec.simp)) {
      entries.set(rec.simp, { ...rec, gloss: rec.gloss });
    }
  }

  return { entries, header };
}

// ---------------------------------------------------------------------------
// FreeDict (fr -> en, es -> en)
// ---------------------------------------------------------------------------

const XML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeXml(text) {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code[0] === '#') {
      const num = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(num) ? String.fromCodePoint(num) : m;
    }
    return XML_ENTITIES[code] ?? m;
  });
}

/** Flatten a TEI fragment to plain text. */
function cleanTei(fragment) {
  let s = fragment.replace(/<[^>]+>/g, '');
  s = decodeXml(s);
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Parse a FreeDict TEI file: one <entry> per headword, the English
 * translations are the <cit type="trans"><quote>..</quote></cit> elements.
 */
function parseFreeDictTei(tei, vocab, accentIndex) {
  const entries = new Map();
  const blocks = tei.split(/<entry\b[^>]*>/).slice(1);
  for (const block of blocks) {
    const body = block.split('</entry>')[0];
    const orths = [...body.matchAll(/<orth(?:\s[^>]*)?>([\s\S]*?)<\/orth>/g)].map((m) =>
      cleanTei(m[1])
    );
    if (!orths.length) continue;
    const quotes = [];
    for (const cit of body.matchAll(/<cit[^>]*type="trans"[^>]*>([\s\S]*?)<\/cit>/g)) {
      for (const q of cit[1].matchAll(/<quote(?:\s[^>]*)?>([\s\S]*?)<\/quote>/g)) {
        const text = cleanTei(q[1]);
        if (text && !quotes.includes(text)) quotes.push(text);
      }
    }
    if (!quotes.length) continue;
    const record = { gloss: quotes[0], extra: quotes.slice(1) };
    for (const orth of orths) {
      const key = orth.toLowerCase();
      if (!vocab.has(key)) continue;
      if (!entries.has(key)) entries.set(key, record);
      const flat = stripDiacritics(key);
      if (flat !== key && !accentIndex.has(flat)) accentIndex.set(flat, key);
    }
  }
  return entries;
}

// ---------------------------------------------------------------------------
// WordNet 3.0 (en -> en)
// ---------------------------------------------------------------------------

const WN_POS = { index: ['noun', 'verb', 'adj', 'adv'], data: ['noun', 'verb', 'adj', 'adv'] };

function parseWordnet(dir, vocab) {
  // 1. index.* : lemma pos synset_cnt ... sense_cnt ... synset_offsets
  const lemmaSenses = new Map(); // lemma -> [{offset, pos}]
  for (const pos of WN_POS.index) {
    const text = fs.readFileSync(path.join(dir, `index.${pos}`), 'utf8');
    for (const line of text.split('\n')) {
      if (!line || line.startsWith(' ')) continue; // licence header
      const f = line.trim().split(/\s+/);
      const lemma = f[0];
      const key = lemma.toLowerCase();
      if (!vocab.has(key)) continue;
      // The index line ends with the synset offsets, each eight digits
      // wide: lemma pos synset_cnt p_cnt [ptr_symbol...] sense_cnt
      // tagsense_cnt synset_offset...
      let end = f.length;
      while (end > 4 && /^\d{8}$/.test(f[end - 1])) end--;
      const offsets = f.slice(end);
      const list = lemmaSenses.get(key) ?? [];
      for (const off of offsets) {
        list.push({ offset: off, pos });
      }
      lemmaSenses.set(key, list);
    }
  }

  // 2. data.* : "offset ... | gloss"
  const glosses = new Map();
  for (const pos of WN_POS.data) {
    const text = fs.readFileSync(path.join(dir, `data.${pos}`), 'utf8');
    for (const line of text.split('\n')) {
      if (!line || line.startsWith(' ')) continue;
      const bar = line.indexOf('| ');
      if (bar < 0) continue;
      const offset = line.slice(0, 8).trim();
      const gloss = cleanWordnetGloss(line.slice(bar + 2));
      if (gloss) glosses.set(`${offset}|${pos}`, gloss);
    }
  }

  const entries = new Map();
  for (const [lemma, senses] of lemmaSenses) {
    const picked = [];
    for (const s of senses) {
      const g = glosses.get(`${s.offset}|${s.pos}`);
      if (g && !picked.includes(g)) picked.push(g);
      if (picked.length >= 3) break;
    }
    if (!picked.length) continue;
    entries.set(lemma, { gloss: picked[0], extra: picked.slice(1) });
  }
  return entries;
}

function cleanWordnetGloss(gloss) {
  let s = gloss;
  s = s.replace(/"[^"]*"/g, ''); // examples
  s = s.replace(/\s*;\s*.*$/, ''); // keep the first sense clause only
  s = s.replace(/\s{2,}/g, ' ').trim();
  s = s.replace(/^,\s*/, '');
  return s;
}

// ---------------------------------------------------------------------------
// Bundle writer
// ---------------------------------------------------------------------------

function writeBundle(src, entries, extraMeta = {}) {
  ensureDir(DATA_DIR);
  const rows = [...entries.entries()].map(([w, rec]) => [
    w,
    rec.extra && rec.extra.length ? [rec.gloss, ...rec.extra] : [rec.gloss],
  ]);

  // The licence notice ships next to the data under this name. It is
  // computed, never configured: a typo here would leave the bundle without
  // its licence.
  const licenseFile = `${src.id}.LICENSE.txt`;

  const meta = {
    id: src.id,
    from: src.from,
    to: src.to,
    label: src.label,
    source: src.source,
    sourceUrl: src.sourceUrl,
    license: src.license,
    licenseFile,
    attribution: src.attribution,
    generatedBy: 'scripts/build-glossaries.mjs',
    words: rows.length,
    ...extraMeta,
  };

  const json = JSON.stringify({ meta, entries: rows });
  const gz = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
  const outFile = path.join(DATA_DIR, `${src.id}.json.gz`);
  fs.writeFileSync(outFile, gz);

  // The plain JSON stays in the cache, only the .gz ships.
  fs.writeFileSync(cachePath(`${src.id}.json`), json);

  const attr = [
    src.attribution,
    '',
    `Source: ${src.source}`,
    `Upstream: ${src.sourceUrl}`,
    `Downloaded from: ${src.download}`,
  ];
  if (extraMeta.sourceCommit) attr.push(`Upstream commit: ${extraMeta.sourceCommit}`);
  if (src.noticeUrl) attr.push(`Licence notice fetched from: ${src.noticeUrl}`);
  if (src.authorsUrl) attr.push(`Authors fetched from: ${src.authorsUrl}`);
  if (extraMeta.sourceSha256) {
    attr.push('', 'Source file checksums (sha256):');
    for (const [name, sha] of Object.entries(extraMeta.sourceSha256)) {
      attr.push(`  ${sha}  ${name}`);
    }
  }
  attr.push(`Licence: ${src.license}`, `Licence file: ${licenseFile}`);
  fs.writeFileSync(path.join(DATA_DIR, `${src.id}.ATTRIBUTION.txt`), `${attr.join('\n')}\n`);

  const raw = Buffer.byteLength(json, 'utf8');
  log(
    `${src.id}: ${rows.length} entries, ${(raw / 1024).toFixed(0)} kB raw, ${(gz.length / 1024).toFixed(0)} kB gzip`
  );
  return { raw, gz: gz.length, words: rows.length };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function buildChinese(src) {
  const vocab = await bibleVocabulary(src.translation);
  const chars = new Set(vocab.tokens.filter((t) => [...t].length === 1 && HAN_RE.test(t)));
  log(`cedict: ${chars.size} distinct Han characters in ${src.translation}`);

  const gzPath = await download(src.download, 'cedict.txt.gz');
  const text = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
  const { entries, header } = parseCedict(text, chars);

  // The CC BY-SA 4.0 legal code travels with the data: the share-alike
  // obligation is only discharged if the licence is with the work.
  const legalCode = await downloadText(src.noticeUrl, 'cc-by-sa-4.0-legalcode.txt');
  // A failed download must not ship as a licence file: check that this is the
  // legal code and not an error page or a redirect.
  for (const marker of [
    'Attribution-ShareAlike 4.0 International',
    'Creative Commons Corporation ("Creative Commons") is not a law firm',
    'Section 1 -- Definitions.',
    'Section 8 -- Interpretation.',
  ]) {
    if (!legalCode.includes(marker)) {
      throw new Error(
        `the CC BY-SA 4.0 legal code fetched from ${src.noticeUrl} is not the legal code ` +
          `(it does not contain "${marker}")`
      );
    }
  }

  fs.writeFileSync(
    path.join(DATA_DIR, `${src.id}.LICENSE.txt`),
    [
      'CC-CEDICT - licence and attribution',
      '',
      'The upstream file starts with the notice below, reproduced verbatim:',
      '',
      ...header.map((l) => l.replace(/^#\s?/, '')),
      '',
      '--- the Creative Commons Attribution-ShareAlike 4.0 International ----',
      '--- legal code, reproduced verbatim ----------------------------------',
      '--- https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt -----',
      '',
      legalCode.trim(),
      '',
    ].join('\n')
  );
  return writeBundle(src, entries, {
    sourceSha256: { 'cedict_1_0_ts_utf-8_mdbg.txt.gz': sha256(gzPath) },
  });
}

async function buildFreeDict(src) {
  const vocab = await bibleVocabulary(src.translation);
  const vocabSet = new Set(vocab.tokens);

  // The TEI source is the dictionary itself: one <entry> per headword with
  // the English translations as <cit type="trans"><quote>..</quote></cit>.
  const tei = await downloadText(src.download, `${src.id}.tei`);

  // The per-dictionary licence that ships with the dictionary in the
  // fd-dictionaries repository, reproduced verbatim.
  const copying = await downloadText(src.noticeUrl, `${src.id}-COPYING.txt`);
  const authors = await downloadText(src.authorsUrl, `${src.id}-AUTHORS.txt`);
  fs.writeFileSync(
    path.join(DATA_DIR, `${src.id}.LICENSE.txt`),
    [
      `FreeDict ${src.id.replace('freedict-', '')} - per-dictionary licence`,
      '',
      'The COPYING file below is the licence that ships with this dictionary in',
      'the FreeDict distribution (fd-dictionaries repository) and is reproduced',
      'verbatim.',
      '',
      `Pinned to fd-dictionaries@${FREEDICT_COMMIT[src.from]}, the same content as`,
      `the ${src.source.replace('FreeDict ', '')} release archive.`,
      '',
      '--- AUTHORS ------------------------------------------------------------',
      '',
      authors.trim() || '(the AUTHORS file of this dictionary is empty)',
      '',
      '--- COPYING (verbatim) -------------------------------------------------',
      '',
      copying,
    ].join('\n')
  );

  const accentIndex = new Map();
  const entries = parseFreeDictTei(tei, vocabSet, accentIndex);

  // Add the accent-stripped aliases so "abime" still finds "abime".
  for (const [flat, real] of accentIndex) {
    if (!entries.has(flat)) entries.set(flat, entries.get(real));
  }
  const code = src.id.replace('freedict-', '');
  return writeBundle(src, entries, {
    sourceCommit: `fd-dictionaries@${FREEDICT_COMMIT[src.from]}`,
    sourceSha256: {
      [`${code}.tei`]: sha256(cachePath(`${src.id}.tei`)),
      COPYING: sha256(cachePath(`${src.id}-COPYING.txt`)),
      AUTHORS: sha256(cachePath(`${src.id}-AUTHORS.txt`)),
    },
  });
}

async function buildWordnet(src) {
  const vocab = await bibleVocabulary(src.translation);
  const vocabSet = new Set(vocab.tokens);

  const tarPath = await download(src.download, 'WNdb-3.0.tar.gz');
  const { execFileSync } = await import('node:child_process');
  const cacheDir = path.dirname(tarPath);
  const extractDir = path.join(cacheDir, 'extract-wordnet');
  ensureDir(extractDir);
  execFileSync('tar', ['-xzf', path.basename(tarPath), '-C', path.basename(extractDir)], {
    cwd: cacheDir,
    stdio: 'inherit',
  });
  const dictDir = path.join(extractDir, 'dict');

  const licence = await downloadText(src.noticeUrl, 'wordnet-LICENSE.txt');
  if (!licence.includes('WordNet Release 3.0')) {
    throw new Error(`the licence fetched from ${src.noticeUrl} is not the WordNet licence`);
  }
  fs.writeFileSync(path.join(DATA_DIR, `${src.id}.LICENSE.txt`), licence);

  const entries = parseWordnet(dictDir, vocabSet);
  return writeBundle(src, entries, {
    sourceSha256: {
      'WNdb-3.0.tar.gz': sha256(tarPath),
      LICENSE: sha256(cachePath('wordnet-LICENSE.txt')),
    },
  });
}

async function main() {
  ensureDir(DATA_DIR);
  ensureDir(CACHE_DIR);
  const results = {};

  for (const lang of LANGS) {
    const src = SOURCES[lang];
    if (!src) {
      log(`unknown language ${lang}`);
      continue;
    }
    log(`--- ${lang} (${src.id}) ---`);
    if (src.kind === 'cedict') results[lang] = await buildChinese(src);
    else if (src.kind === 'freedict') results[lang] = await buildFreeDict(src);
    else if (src.kind === 'wordnet') results[lang] = await buildWordnet(src);
  }

  const total = Object.values(results).reduce((a, r) => a + r.gz, 0);
  log(`total gzip size: ${(total / 1024).toFixed(0)} kB`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
