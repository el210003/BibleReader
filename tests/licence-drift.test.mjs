// The licence paperwork must match what actually ships.
//
// These are drift guards: they fail when the documents and the data files stop
// telling the same story, and they do not care how the prose is worded.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'electron', 'data');
const read = (p) => fs.readFileSync(p, 'utf8');
const licenses = read(path.join(ROOT, 'LICENSES.md'));

const bundles = fs
  .readdirSync(DATA)
  .filter((f) => f.endsWith('.json.gz'))
  .map((f) => f.replace(/\.json\.gz$/, ''));

/** A marker that must be in the licence file of a bundle that claims it. */
const LICENSE_MARKERS = {
  'cc-cedict-zh-hant-en': 'Creative Commons Attribution-ShareAlike 4.0',
  'freedict-fra-eng': 'GNU GENERAL PUBLIC LICENSE',
  'freedict-spa-eng': 'GNU GENERAL PUBLIC LICENSE',
  'wordnet-3-0-en-en': 'WordNet Release 3.0',
};

test('every bundle ships the licence it claims', () => {
  for (const [id, marker] of Object.entries(LICENSE_MARKERS)) {
    const file = path.join(DATA, `${id}.LICENSE.txt`);
    assert.ok(fs.existsSync(file), `${id} has no licence file`);
    assert.ok(read(file).includes(marker), `${id}.LICENSE.txt does not contain "${marker}"`);
  }
});

test('the CC BY-SA 4.0 legal code travels with the Chinese bundle', () => {
  const file = read(path.join(DATA, 'cc-cedict-zh-hant-en.LICENSE.txt'));
  // The legal code itself, not only the name of the licence: the upstream
  // CC-CEDICT header already carries the title, so the markers below are the
  // ones that only the legal code has.
  assert.ok(file.includes('Attribution-ShareAlike 4.0 International'), 'the licence title is missing');
  assert.ok(
    file.includes('Creative Commons Corporation ("Creative Commons") is not a law firm'),
    'the legal code preamble is missing'
  );
  assert.ok(file.includes('Section 1 -- Definitions.'), 'the legal code stops before its first section');
  assert.ok(
    file.includes('Section 8 -- Interpretation.'),
    'the legal code is truncated: the last section is missing'
  );
});

test('an attribution file points at the licence file, it does not claim it', () => {
  for (const id of bundles) {
    const attr = read(path.join(DATA, `${id}.ATTRIBUTION.txt`));
    assert.ok(
      !/reproduced verbatim in this file/.test(attr),
      `${id}.ATTRIBUTION.txt claims the licence is inside itself`
    );
    assert.ok(attr.includes(`${id}.LICENSE.txt`), `${id}.ATTRIBUTION.txt does not name the licence file`);
  }
});

test('the attribution names the licence file that really holds the notice', () => {
  for (const id of bundles) {
    const attr = read(path.join(DATA, `${id}.ATTRIBUTION.txt`));
    const named = attr.match(/^Licence file: (.+)$/m);
    assert.ok(named, `${id}.ATTRIBUTION.txt has no "Licence file:" line`);
    assert.equal(
      named[1].trim(),
      `${id}.LICENSE.txt`,
      `${id}.ATTRIBUTION.txt points at "${named[1].trim()}", not at its own licence file`
    );
    assert.ok(
      fs.existsSync(path.join(DATA, named[1].trim())),
      `${id}.ATTRIBUTION.txt points at a file that does not exist`
    );
  }
});

test('the attribution names where the payload was fetched from', () => {
  for (const id of bundles) {
    const attr = read(path.join(DATA, `${id}.ATTRIBUTION.txt`));
    const fetched = attr.match(/^Downloaded from: (https:\/\/\S+)$/m);
    assert.ok(fetched, `${id}.ATTRIBUTION.txt does not name the URL it was fetched from`);
    assert.ok(
      !/undefined/.test(attr),
      `${id}.ATTRIBUTION.txt has an "undefined" in it - a field was not filled in`
    );
  }
});

test('the FreeDict attribution names the pinned upstream commit', () => {
  const script = read(path.join(ROOT, 'scripts', 'build-glossaries.mjs'));
  for (const id of ['freedict-fra-eng', 'freedict-spa-eng']) {
    const attr = read(path.join(DATA, `${id}.ATTRIBUTION.txt`));
    const match = attr.match(/fd-dictionaries@([0-9a-f]{40})/);
    assert.ok(match, `${id} does not name a pinned commit`);
    assert.ok(script.includes(match[1]), `the build script does not pin ${match[1]}`);
    // the URL the payload came from must be the pinned one, not a moving target
    assert.ok(
      attr.includes(`raw.githubusercontent.com/freedict/fd-dictionaries/${match[1]}/`),
      `${id} does not name the pinned URL it was fetched from`
    );
  }
});

test('the authors summarised in LICENSES.md are the authors in the bundled AUTHORS', () => {
  const start = licenses.indexOf('### FreeDict fra-eng / spa-eng');
  assert.ok(start >= 0, 'LICENSES.md has no FreeDict section');
  const section = licenses.slice(start, licenses.indexOf('\n### ', start + 1) > 0 ? licenses.indexOf('\n### ', start + 1) : undefined);
  const names = [...section.matchAll(/([A-Z][\w.'-]+(?: [A-Z][\w.'-]+)*) \((\d{4})\)/g)].map((m) => ({
    name: m[1],
    year: m[2],
  }));
  assert.ok(names.length >= 3, `no author summary found in LICENSES.md (${names.length})`);
  const authors = read(path.join(DATA, 'freedict-fra-eng.LICENSE.txt'));
  for (const { name, year } of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.ok(
      new RegExp(`${escaped}[^\\n]*${year}`).test(authors),
      `the bundled AUTHORS has no "${name} (${year})"`
    );
  }
});
