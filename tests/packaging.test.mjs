// The packaging list: what actually ends up in the installer.
//
// The dictionary bundles carry their own licence and attribution files, but
// LICENSES.md (the document that names every bundled source, its licence, the
// upstream URL, the share-alike obligation and how the subsets were built) and
// the app's own MIT LICENSE live in the repository root. If they are not in
// build.files they do not ship, and the installer's legal notices are
// incomplete. There was no test for this; there is one now.
//
// The question is not "does the list look right" but "does the installer ship
// this file", so the answers come from electron-builder's own file matcher -
// the same code that builds the installer - rather than from a hand-written
// reading of the glob patterns.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const files = pkg.build?.files ?? [];

const require = createRequire(import.meta.url);
let FileMatcher;
try {
  ({ FileMatcher } = require('app-builder-lib/out/fileMatcher.js'));
} catch (e) {
  throw new Error(
    `electron-builder's file matcher is not available (${e.message}); ` +
      'the packaging list cannot be checked against the real installer'
  );
}

const matcher = new FileMatcher(ROOT, ROOT, (s) => s, files);
const filter = matcher.createFilter();
const notADirectory = { isDirectory: () => false };

/** Would this file be in the installer? */
function ships(relativePath) {
  return filter(path.join(ROOT, relativePath), notADirectory);
}

const DATA = path.join(ROOT, 'electron', 'data');
const bundles = fs.readdirSync(DATA).filter((f) => f.endsWith('.json.gz'));

test('the installer ships the licence documents', () => {
  assert.ok(ships('LICENSES.md'), 'LICENSES.md does not ship');
  assert.ok(ships('LICENSE'), 'LICENSE does not ship');
});

test('the licence documents exist in the repository', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'LICENSES.md')), 'LICENSES.md is missing');
  assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')), 'LICENSE is missing');
});

test('the per-bundle notices ship with the data', () => {
  assert.ok(bundles.length > 0, 'there are no bundles to ship');
  for (const bundle of bundles) {
    const id = bundle.replace(/\.json\.gz$/, '');
    assert.ok(ships(`electron/data/${bundle}`), `${bundle} does not ship`);
    assert.ok(ships(`electron/data/${id}.LICENSE.txt`), `${id}.LICENSE.txt does not ship`);
    assert.ok(ships(`electron/data/${id}.ATTRIBUTION.txt`), `${id}.ATTRIBUTION.txt does not ship`);
    for (const notice of [`${id}.LICENSE.txt`, `${id}.ATTRIBUTION.txt`]) {
      assert.ok(
        fs.existsSync(path.join(DATA, notice)),
        `${notice} is missing next to ${bundle}`
      );
    }
  }
});

test('the packaging list still leaves out what it meant to', () => {
  assert.ok(ships('electron/main.cjs'), 'the main process does not ship');
  assert.ok(ships('dist/index.html'), 'the built renderer does not ship');
  assert.ok(!ships('electron/doctor.cjs'), 'the doctor script ships after all');
});
