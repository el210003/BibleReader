// Word resolution under the mouse.
//
// The verse text is split across several nodes by the TTS highlight, the verse
// number lives in a sibling span, and Chinese has no spaces at all. These
// tests pin down how the resolver behaves in each of those cases.

import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveWordAt } from '../src/word.ts';

const EN = 'For God so loved the world';

test('finds a plain word in one text node', () => {
  const parts = [{ text: EN }];
  const at = EN.indexOf('loved');
  const hit = resolveWordAt(parts, at);
  assert.ok(hit);
  assert.equal(hit.word, 'loved');
  assert.equal(hit.start, at);
  assert.equal(hit.end, at + 'loved'.length);
  assert.deepEqual(hit.ranges, [{ partIndex: 0, start: at, end: at + 5 }]);
});

test('keeps the word whole when the TTS split it across two nodes', () => {
  const parts = [{ text: 'For God so lo' }, { text: 'ved the world' }];
  const hit = resolveWordAt(parts, 13); // the "v" of "ved"
  assert.ok(hit);
  assert.equal(hit.word, 'loved');
  assert.equal(hit.start, 11);
  assert.equal(hit.end, 16);
  assert.deepEqual(hit.ranges, [
    { partIndex: 0, start: 11, end: 13 },
    { partIndex: 1, start: 0, end: 3 },
  ]);
});

test('punctuation is never part of the word', () => {
  const text = 'Jesus said, "Amen."';
  const parts = [{ text }];
  const at = text.indexOf('Amen');
  const hit = resolveWordAt(parts, at);
  assert.equal(hit.word, 'Amen');
  assert.equal(hit.word.includes('.'), false);
  assert.equal(hit.end, at + 4); // the full stop is not part of the word
  // a quote that is not attached to a word resolves to nothing
  assert.equal(resolveWordAt(parts, text.indexOf('"')), null);
  // neither does the space right behind the comma
  assert.equal(resolveWordAt(parts, text.indexOf(',') + 1), null);
});

test('a caret just past the last letter still finds the word', () => {
  const parts = [{ text: 'love' }];
  const hit = resolveWordAt(parts, 4);
  assert.ok(hit);
  assert.equal(hit.word, 'love');
});

test('Hebrew with niqqud is one word', () => {
  const text = 'בְּרֵאשִׁית בָּרָא אֱלֹהִים';
  const parts = [{ text }];
  const first = 'בְּרֵאשִׁית';
  const hit = resolveWordAt(parts, 3); // inside the first word, on a vowel point
  assert.ok(hit);
  assert.equal(hit.word, first);
  // the niqqud belongs to the word, the space after it does not
  assert.equal(hit.word.includes(' '), false);
  const second = resolveWordAt(parts, first.length + 2);
  assert.equal(second.word, 'בָּרָא');
});

test('the verse number is ignored', () => {
  const parts = [
    { text: '16', skip: true },
    { text: EN },
  ];
  // inside the verse number there is no word
  assert.equal(resolveWordAt(parts, 0), null);
  assert.equal(resolveWordAt(parts, 1), null);
  // but the scripture text is still resolvable (offsets include the number)
  const at = EN.indexOf('loved');
  const hit = resolveWordAt(parts, 2 + at);
  assert.ok(hit);
  assert.equal(hit.word, 'loved');
});

test('a word does not jump across a skipped part', () => {
  const parts = [{ text: 'abc' }, { text: '12', skip: true }, { text: 'def' }];
  // global offsets: abc = 0..2, "12" = 3..4, def = 5..7
  assert.equal(resolveWordAt(parts, 5).word, 'def');
  assert.equal(resolveWordAt(parts, 2).word, 'abc');
  assert.notEqual(resolveWordAt(parts, 5).word, 'abcdef');
});

test('Chinese is looked up one character at a time', () => {
  const parts = [{ text: '神愛世人' }];
  const hit = resolveWordAt(parts, 1);
  assert.ok(hit);
  assert.equal(hit.word, '愛');
  assert.deepEqual(hit.ranges, [{ partIndex: 0, start: 1, end: 2 }]);
});

test('an offset outside the text finds nothing', () => {
  const parts = [{ text: 'love' }];
  assert.equal(resolveWordAt(parts, -1), null);
  assert.equal(resolveWordAt(parts, 99), null);
  assert.equal(resolveWordAt([], 0), null);
});
