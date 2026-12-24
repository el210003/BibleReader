// Resolving the word under the mouse.
//
// The verse text is NOT one DOM node: the TTS highlight splits it into several
// <span>/<mark> pieces, and the verse number lives in a sibling span. So the
// resolver works on a list of text PARTS and returns the word together with
// the ranges it covers, which may span several parts.
//
// Everything below `resolveWordAt` is a pure function: it takes parts and an
// offset and returns a word. The DOM helpers at the bottom only translate
// between the DOM and these plain data structures.

/** One piece of the verse text. */
export type WordPart = {
  /** the text of the part */
  text: string;
  /** parts that are not scripture text (the verse number) are skipped */
  skip?: boolean;
};

/** A word range inside one part, in UTF-16 offsets. */
export type WordRange = {
  partIndex: number;
  /** inclusive */
  start: number;
  /** exclusive */
  end: number;
};

/** The word under a given offset. */
export type WordHit = {
  /** the word to look up */
  word: string;
  /** offsets in the concatenation of every part (skipped parts included) */
  start: number;
  /** exclusive */
  end: number;
  /** the parts the word covers, in order */
  ranges: WordRange[];
};

const HAN_RE = /\p{Script=Han}/u;
const WORD_CHAR_RE = /[\p{L}\p{M}\p{N}]/u;
/** Joiners that stay inside a word: apostrophes and the Hebrew geresh. */
const JOINER_RE = /['’ʼ՚׳]/u;

type StreamChar = {
  ch: string;
  /** offset in the concatenation of all parts */
  global: number;
  partIndex: number;
  /** offset inside the part */
  partOffset: number;
  /** true when a skipped part sits between the previous char and this one */
  barrier: boolean;
};

function isWordChar(ch: string): boolean {
  return WORD_CHAR_RE.test(ch);
}

/** Build the flat character stream plus the global offset of every part. */
function buildStream(parts: WordPart[]): { chars: StreamChar[]; partStarts: number[] } {
  const chars: StreamChar[] = [];
  const partStarts: number[] = [];
  let global = 0;
  let barrier = false;

  parts.forEach((part, partIndex) => {
    partStarts.push(global);
    if (part.skip) {
      global += part.text.length;
      barrier = true;
      return;
    }
    let off = 0;
    for (const ch of part.text) {
      chars.push({ ch, global: global + off, partIndex, partOffset: off, barrier });
      barrier = false;
      off += ch.length;
    }
    global += part.text.length;
  });

  return { chars, partStarts };
}

/** Can the word extend to chars[i-1]? */
function canExtendLeft(chars: StreamChar[], i: number): boolean {
  if (i <= 0) return false;
  if (chars[i].barrier) return false; // a skipped part sits in between
  const prev = chars[i - 1];
  if (JOINER_RE.test(prev.ch)) {
    if (prev.barrier) return false;
    const before = i >= 2 ? chars[i - 2] : null;
    return !!before && isWordChar(before.ch) && !HAN_RE.test(before.ch);
  }
  return isWordChar(prev.ch) && !HAN_RE.test(prev.ch);
}

/** Can the word extend to chars[i+1]? */
function canExtendRight(chars: StreamChar[], i: number): boolean {
  if (i + 1 >= chars.length) return false;
  const next = chars[i + 1];
  if (next.barrier) return false; // a skipped part sits in between
  if (JOINER_RE.test(next.ch)) {
    const after = i + 2 < chars.length ? chars[i + 2] : null;
    return !!after && !after.barrier && isWordChar(after.ch) && !HAN_RE.test(after.ch);
  }
  return isWordChar(next.ch) && !HAN_RE.test(next.ch);
}

function rangesOf(chars: StreamChar[], from: number, to: number): WordRange[] {
  const ranges: WordRange[] = [];
  for (let i = from; i <= to; i++) {
    const c = chars[i];
    const last = ranges[ranges.length - 1];
    if (last && last.partIndex === c.partIndex) {
      last.end = c.partOffset + c.ch.length;
    } else {
      ranges.push({ partIndex: c.partIndex, start: c.partOffset, end: c.partOffset + c.ch.length });
    }
  }
  return ranges;
}

/**
 * Resolve the word at `offset`.
 *
 * `offset` is an index into the concatenation of every part (skipped parts
 * included), so it can be produced straight from a DOM caret position.
 *
 * Returns null when there is no word there: inside a skipped part (the verse
 * number), on whitespace with no word before it, or outside the text.
 */
export function resolveWordAt(parts: WordPart[], offset: number): WordHit | null {
  if (!parts.length || offset < 0) return null;
  const { chars } = buildStream(parts);
  if (!chars.length) return null;

  let idx = -1;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i].global === offset) {
      idx = i;
      break;
    }
  }
  if (idx < 0) {
    // The caret may sit just past the last character of the text.
    const last = chars[chars.length - 1];
    if (last && offset === last.global + last.ch.length && isWordChar(last.ch)) {
      idx = chars.length - 1;
    } else {
      // The offset landed in a skipped part (the verse number) or outside.
      return null;
    }
  }

  // A caret sits between two characters: when the character under the pointer
  // is not part of a word, fall back to the character before it, which is the
  // usual "the pointer sits on the right half of the last letter" case.
  let unitStart = idx;
  let unitEnd = idx;
  if (!isWordChar(chars[idx].ch)) {
    const prev = idx > 0 ? chars[idx - 1] : null;
    if (!prev || chars[idx].barrier || !isWordChar(prev.ch)) return null;
    unitStart = idx - 1;
    unitEnd = idx - 1;
  }

  // Chinese: the unit is the single character.
  if (HAN_RE.test(chars[unitStart].ch)) {
    const c = chars[unitStart];
    return {
      word: c.ch,
      start: c.global,
      end: c.global + c.ch.length,
      ranges: [{ partIndex: c.partIndex, start: c.partOffset, end: c.partOffset + c.ch.length }],
    };
  }

  // A Latin-script word: expand over word characters.
  let from = unitStart;
  let to = unitEnd;
  while (canExtendLeft(chars, from)) from--;
  while (canExtendRight(chars, to)) to++;

  const word = chars.slice(from, to + 1).map((c) => c.ch).join('');
  if (!word) return null;

  return {
    word,
    start: chars[from].global,
    end: chars[to].global + chars[to].ch.length,
    ranges: rangesOf(chars, from, to),
  };
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

export type DomParts = {
  parts: WordPart[];
  /** the DOM text node of each part, so a hit can be turned back into a Range */
  nodes: (Text | null)[];
};

/**
 * Collect the text parts of an element in document order. Nodes inside a
 * `.vnum` (the verse number) are collected but marked as skipped, so they
 * never take part in a word.
 */
export function collectDomParts(root: Element): DomParts {
  const parts: WordPart[] = [];
  const nodes: (Text | null)[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? '';
    const parent = node.parentElement;
    parts.push({ text, skip: !!parent?.closest('.vnum') });
    nodes.push(node as Text);
    node = walker.nextNode();
  }
  return { parts, nodes };
}

type Caret = { node: Node; offset: number };

function caretAt(x: number, y: number): Caret | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) return { node: range.startContainer, offset: range.startOffset };
  }
  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
  }
  return null;
}

/** Resolve the word at a screen position inside the given parts. */
export function wordAtPoint(dom: DomParts, x: number, y: number): WordHit | null {
  const caret = caretAt(x, y);
  if (!caret) return null;
  let node: Node | null = caret.node;
  let offset = caret.offset;
  if (node.nodeType !== Node.TEXT_NODE) {
    node = node.childNodes[offset] ?? null;
    offset = 0;
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  }
  const partIndex = dom.nodes.indexOf(node as Text);
  if (partIndex < 0) return null;
  let global = 0;
  for (let i = 0; i < partIndex; i++) global += dom.parts[i].text.length;
  global += offset;
  return resolveWordAt(dom.parts, global);
}

/** The on-screen rectangle of a hit, so the tooltip can sit next to the word. */
export function hitRect(dom: DomParts, hit: WordHit): DOMRect | null {
  const first = hit.ranges[0];
  const last = hit.ranges[hit.ranges.length - 1];
  if (!first || !last) return null;
  const startNode = dom.nodes[first.partIndex];
  const endNode = dom.nodes[last.partIndex];
  if (!startNode || !endNode) return null;
  const range = document.createRange();
  try {
    range.setStart(startNode, first.start);
    range.setEnd(endNode, last.end);
  } catch {
    return null;
  }
  return range.getBoundingClientRect();
}
