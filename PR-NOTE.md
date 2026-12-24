# PR note — dictionary lookup on hover (BibleReader #1)

**Branch:** `el210003/biblereader-dictionary` · **Base:** `main` · **Status:** ready for review, not merged.

---

## 1. What this PR does

Pointing at a word in the verse shows a small tooltip with a definition, in the target
language chosen in **Reading settings → Dictionary language** (default: English). The
source language follows the translation you are reading, so the Chinese text is looked
up as Chinese and the Hebrew text as Hebrew.

The old native tooltip ("Click to read this verse") is gone from the verse element; the
verse keeps its **accessible name** as `aria-label="Verse 1 — Click to read this verse"`,
so screen-reader users still get the hint, and the element stays keyboard reachable
(`role="button"`, `tabIndex=0`, Enter speaks the verse).

## 2. The provider architecture (online primary + offline fallback)

The UI never learns where a definition came from. It asks a provider:

```ts
export type DictPair = { from: string; to: string };
export type DictEntry = {
  word: string; gloss: string; pair: DictPair;
  source?: string; extra?: string[]; origin?: 'online' | 'offline';
};
export type DictLookup =
  | { kind: 'entry'; entry: DictEntry }
  | { kind: 'notfound'; reason?: 'no-entry' | 'no-data' }
  | { kind: 'unavailable'; reason: 'offline-no-bundle' | 'not-configured' | 'no-provider'; message?: string }
  | { kind: 'error'; message: string };

export interface DictionaryProvider {
  id: string; label: string; pairs: DictPair[];
  lookup(word: string, pair: DictPair, signal?: AbortSignal): Promise<DictLookup>;
}
```

- `src/dictionary.ts` holds the interface, a **registry** (`registerProvider`,
  `providerFor`, `pairAvailable`), the **stub provider** ("no data installed") and the
  **tooltip state machine** (`DictionaryController`).
- `src/word.ts` holds the **pure word resolver**: given the text parts of a verse and
  an offset it returns the word and the ranges it covers — a word that the TTS split
  across two nodes is still one word, the verse number is skipped, Hebrew keeps its
  niqqud, and Chinese is resolved one character at a time.
- `electron/dictionary.cjs` is the backend in the **main process**. The renderer never
  fetches anything cross-origin itself; it asks over IPC (`dict:lookup`, `dict:cancel`,
  `dict:config`).

Order of business in `electron/dictionary.cjs`:

1. the **online** source, when it is enabled;
2. on a miss **or** a failure, the **bundled offline glossary** for that pair;
3. an honest state when neither can answer.

### Cancelling a lookup really cancels the request

When the word under the pointer changes, the request that is still in flight is
aborted — not only in the renderer, but in the **main process**, where the upstream
HTTP request lives:

- the renderer sends a `requestId` with every `dict:lookup`;
- `electron/main.cjs` keeps an `AbortController` per request id and aborts it when
  `dict:cancel` arrives for that id;
- the abort signal is combined with the timeout signal in
  `electron/dictionary.cjs`, so the `fetch` itself is torn down;
- a cancelled lookup does **not** fall back to the offline glossary: the answer would
  be for a word the reader has already moved away from.

The renderer does not wait for the main process to acknowledge the cancellation: the
abort settles the lookup at once, whether or not the IPC call ever answers. A
superseded word therefore costs neither a pending request nor the 4 s timeout
(unit tests "the app provider cancels the request in the main process when the word
changes" and "a cancelled lookup aborts the upstream request").

The protocol handling and the configurable endpoint are **vendor-neutral**: the endpoint
is a URL template read from the environment. What *is* Wiktionary-specific is the
**default** endpoint and its label; the parser also recognises the common JSON shapes a
dictionary service may answer with. The default is the English Wiktionary query API,
which needs no account, no key and no configuration.

| variable | default | meaning |
|---|---|---|
| `BIBLEREADER_DICT_URL` | the English Wiktionary query API | URL template; `{word}`, `{from}`, `{to}`, `{context}` are substituted |
| `BIBLEREADER_DICT_KEY` | – | optional key, sent as the `X-API-Key` header only (never in the query string) |
| `BIBLEREADER_DICT_TIMEOUT` | `4000` | request timeout in ms |
| `BIBLEREADER_DICT_OFFLINE` | – | `1` switches the online lookup off |
| `BIBLEREADER_DICT_CONTEXT` | – | `1` sends the verse context with the word |
| `BIBLEREADER_DICT_LABEL` | `Wiktionary (online)` | the label shown in the tooltip |
| `BIBLEREADER_DICT_TARGETS` | `en` | the target languages the online source answers in |

## 3. Privacy

**The word under the pointer leaves the machine when the online lookup runs.** The
lookup happens in the Electron main process (the renderer never fetches anything
itself); only the word and the language pair are sent. The verse context is **not**
sent unless `BIBLEREADER_DICT_CONTEXT=1` is set explicitly. Everything else — the
scripture, the audio, the settings — stays on the machine, and the offline glossaries
are read from disk. `BIBLEREADER_DICT_OFFLINE=1` makes the app use no network at all.

## 4. The states (the tooltip is never blank)

| state | what the tooltip shows |
|---|---|
| loading | the word + "Looking up…" |
| online hit | the word, the gloss, the pair, the source label, "from the online dictionary" |
| offline hit | the word, the gloss, the pair, the source label, "from the offline glossary" |
| not found | the word + "No entry for this word" (neither the online source nor the offline glossary has it) |
| offline, no glossary | the word + "No offline glossary for this language pair" (+ the reason the online lookup failed) |
| error | the word + "Lookup failed" + the reason |

A **stale answer is never painted**: the controller aborts the lookup in flight when the
word changes and drops an answer whose request is no longer the current one (unit test
"a stale answer is never painted").

All six states have their own message in all four UI locales (`zh-Hant`, `en`, `es`,
`fr` in `src/i18n.ts`).

## 5. Settings

A new pref `dictLang` (the **target** language, default `en`) in `Prefs`, saved with the
others under `biblereader.prefs.v1`. An old prefs blob without the key is tolerated (the
default is used). The panel lists the target languages in their own words
(繁體中文, English, Español, Français, עברית) and marks the ones that cannot be served
today as "not available" — the list is honest, it does not pretend a pair works.

## 6. The bundled offline glossaries — licences and attribution

The bundles are **subsets**: only the words that occur in the Bible (the vocabulary
comes from the app's own scripture source, bolls.life). They are regenerated with
`node scripts/build-glossaries.mjs`; the script header names every source and its
licence. The full table is in [LICENSES.md](LICENSES.md); each data file ships with
its own `*.LICENSE.txt` and `*.ATTRIBUTION.txt`.

| bundle | pair | source | licence | entries | size (gzipped) |
|---|---|---|---|---|---|
| `cc-cedict-zh-hant-en` | Chinese → English | CC-CEDICT 1.0 | **CC BY-SA 4.0** | 4,217 | 130 kB |
| `freedict-fra-eng` | French → English | FreeDict fra-eng 0.4.1 | the dictionary's own `COPYING` (**GPL-2.0-or-later**) | 3,412 | 41 kB |
| `freedict-spa-eng` | Spanish → English | FreeDict spa-eng 0.3.1 | the dictionary's own `COPYING` (**GPL-2.0-or-later**) | 1,992 | 23 kB |
| `wordnet-3-0-en-en` | English → English | WordNet 3.0 | the Princeton University WordNet licence | 6,551 | 262 kB |
| **total** | | | | **16,172** | **456 kB** |

- The CC BY-SA 4.0 obligation lives on the **data file**, not on the app's MIT code, and
  the file says so in its header.
- The **full legal code** of the Creative Commons Attribution-ShareAlike 4.0
  International travels with the Chinese bundle
  (`cc-cedict-zh-hant-en.LICENSE.txt`), not only the name of the licence. The build
  script refuses to write the bundle if the legal code did not download correctly.
- The FreeDict licences were **fetched**, not assumed: the `COPYING` file that ships
  with each dictionary in the `fd-dictionaries` repository is reproduced verbatim next
  to the data file (it is GPL-2.0-or-later, **not** CC BY-SA).
- The WordNet licence notice is reproduced verbatim as well.

### Where the bytes came from

Every attribution file names the URL its payload was fetched from, the sha256 of
each source file, and the licence file that holds the notice:

| bundle | fetched from | licence notice fetched from |
|---|---|---|
| `cc-cedict-zh-hant-en` | `mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz` | `creativecommons.org/licenses/by-sa/4.0/legalcode.txt` |
| `freedict-fra-eng` | `raw.githubusercontent.com/freedict/fd-dictionaries@d19813107a6d…/fra-eng/fra-eng.tei` | the same commit, `fra-eng/COPYING` |
| `freedict-spa-eng` | `raw.githubusercontent.com/freedict/fd-dictionaries@f1df87f65074…/spa-eng/spa-eng.tei` | the same commit, `spa-eng/COPYING` |
| `wordnet-3-0-en-en` | `wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz` | `wordnetcode.princeton.edu/3.0/LICENSE` |

The FreeDict files are pinned to a commit of `fd-dictionaries`, and the files at
those commits are **byte-identical** to the ones in the official release archives
(`freedict-fra-eng-0.4.1.src.tar.xz`, `freedict-spa-eng-0.3.1.src.tar.xz`) — checked
by sha256. The full table is in [LICENSES.md](LICENSES.md).

### The legal notices ship with the installer

`LICENSE` (the app's MIT licence) and `LICENSES.md` (the table of every bundled
source) are in the `build.files` list of `package.json`, and every `.json.gz` ships
next to its own `*.LICENSE.txt` and `*.ATTRIBUTION.txt`. `tests/packaging.test.mjs`
checks this against **electron-builder's own file matcher**, so the test answers the
question the installer actually answers ("does this file ship?"), not the question a
reading of the glob patterns would answer.

### The licence decision (the owner's call)

The owner has decided: **the FreeDict `fra-eng` and `spa-eng` bundles stay as shipped,
under GPL-2.0-or-later.** They are **not** being replaced with a permissively licensed
source; a Wiktionary-derived bundle was considered and rejected.

That is consistent with the rest of this PR:

- the licences sit on the **data files** — the app's own code stays MIT;
- the obligations are carried by `LICENSES.md` and by the per-bundle `*.LICENSE.txt` and
  `*.ATTRIBUTION.txt` files that ship next to each `.json.gz`;
- the decision was taken **after** the licences were fetched and verified: the `COPYING`
  file that ships with each dictionary in the `fd-dictionaries` repository is
  **GPL-2.0-or-later**, not the CC BY-SA 4.0 that FreeDict's project-wide note might
  suggest. The verified text is reproduced verbatim next to the data.

**No Greek**: the catalogue has no Greek scripture, so no Greek dictionary is bundled or
looked up.

**No Hebrew offline glossary**: the offline Hebrew sources considered either do not
carry a clean permissive grant or are too large to ship as a subset, so Hebrew is
served by the online lookup only. The app says so plainly instead of pretending.

## 7. The test output

`npm test` (`node --test tests/`) — **53 tests, 53 pass, 0 fail** (the run takes about
0.3 s and exits 0):

```
✔ reads the definition out of a Wiktionary extract
✔ reads the common JSON shapes a dictionary service may answer with
✔ the bundled glossaries cover the pairs the app advertises
✔ an online hit is an online entry
✔ an online miss falls back to the bundled glossary
✔ a word in neither source is not found
✔ a failing online lookup falls back to the bundled glossary
✔ without a network and without a bundle the answer is honest
✔ with the online source switched off the offline glossary answers
✔ the offline glossary answers for Chinese, character by character
✔ the config reports the endpoint, the timeout and the pairs
✔ the API key travels in the header, never in the query string
✔ a cancelled lookup aborts the upstream request
✔ the scripture languages come from the catalogue
✔ the targets are the catalogue languages, in their own words
✔ a language without a provider is reported as unavailable
✔ the stub provider covers every scripture language and says no data
✔ registering a provider twice replaces it
✔ the tooltip goes from loading to an entry
✔ the tooltip goes from loading to not found
✔ the tooltip goes from loading to an error
✔ a pair with no provider is unavailable, not broken
✔ a stale answer is never painted
✔ a new request aborts the lookup that is still in flight
✔ cancelling goes back to idle
✔ the app provider cancels the request in the main process when the word changes
✔ every bundle ships the licence it claims
✔ the CC BY-SA 4.0 legal code travels with the Chinese bundle
✔ an attribution file points at the licence file, it does not claim it
✔ the attribution names the licence file that really holds the notice
✔ the attribution names where the payload was fetched from
✔ the FreeDict attribution names the pinned upstream commit
✔ the authors summarised in LICENSES.md are the authors in the bundled AUTHORS
✔ normalizes the CUV character-spacing quirk
✔ leaves Latin text intact but collapses double spaces
✔ does not strip spaces between Latin words
✔ maps every real boundary onto verse offsets in order
✔ bridges punctuation gaps so the overlay does not flicker
✔ counts boundaries that do not appear in the verse as unmapped
✔ never maps a span past the end of the verse
✔ the installer ships the licence documents
✔ the licence documents exist in the repository
✔ the per-bundle notices ship with the data
✔ the packaging list still leaves out what it meant to
✔ finds a plain word in one text node
✔ keeps the word whole when the TTS split it across two nodes
✔ punctuation is never part of the word
✔ a caret just past the last letter still finds the word
✔ Hebrew with niqqud is one word
✔ the verse number is ignored
✔ a word does not jump across a skipped part
✔ Chinese is looked up one character at a time
✔ an offset outside the text finds nothing
ℹ tests 53
ℹ pass 53
ℹ fail 0
```

No test touches the network: the online lookup is injected as a fake
(`dictionary.lookup(args, { online })`).

## 8. The app observations

Run with `npm run build && npm run smoke` (the smoke mode drives the real renderer and
prints what it sees). Real output, not claims:

**Default configuration (online on):**

| chapter | the tooltip shows |
|---|---|
| Chinese (`CUV`) | `耶` `(phonetic ye)` `[ye1]` — 繁體中文 → English — CC-CEDICT (offline glossary) — *from the offline glossary* |
| English (`WEB`) | `now` — *used to preface a command or reproof or request* — at the present moment — without delay or hesitation — English → English — WordNet 3.0 (offline glossary) — *from the offline glossary* |
| Spanish (`RV1960`) | `pero` — *but* — Español → English — FreeDict spa-eng (offline glossary) — *from the offline glossary* |
| French (`FRLSG`) | `Lea` — *surname from Vietnamese* — Français → English — Wiktionary (online) — *from the online dictionary* |
| Hebrew (`WLC`) | `וְהַנָּחָשׁ֙` — *No entry for this word* — עברית → English |

**With the online source switched off** (`BIBLEREADER_DICT_OFFLINE=1`): the Chinese,
English, Spanish and French hovers answer from the offline glossary, and the Hebrew
hover shows *No offline glossary for this language pair*.

**With an unreachable endpoint** (`BIBLEREADER_DICT_URL=http://127.0.0.1:9/…`): the four
bundled pairs fall back to the offline glossary; the Hebrew hover shows
*No offline glossary for this language pair* + *fetch failed*.

**Everything else still works** (same smoke run):

- clicking a verse still speaks it: `clickTest.playing=true`, 20 highlight marks,
  `markCheck=true`;
- selection → speak still works: `selTest.barShown=true`, `▶ 朗讀選取` / `整節`;
- the verse keeps its accessible name and loses the native tooltip:
  `verseAriaLabel="Verse 1 — Click to read this verse"`, `verseTitle=null`;
- the Hebrew chapter is still RTL: `dir="rtl"`, `lang="he"`, `gutterMirrored=true`,
  24 verses, the marks map onto the right characters;
- the new setting survives a reload:
  `[smoke] dictlang stored: {"stored":"es"}` → `[smoke] after reload: {"restored":"es", …}`;
- the settings list is honest:
  `繁體中文 · not available`, `English`, `Español · not available`,
  `Français · not available`, `עברית · not available` (Hebrew source, online on → only
  English is a served target).

No exception was thrown in any run; the console output is in the smoke log.

## 9. The risks

1. **The online source is a third party.** The default is Wiktionary, whose API is
   stable but not a commercial SLA. If it changes, the configurable endpoint is the
   escape hatch. The offline bundles keep the feature useful when it does not answer.
2. **The offline coverage is partial.** 16,172 entries in total: an English word that
   is not in the WordNet subset, or a French word that is not in the FreeDict subset,
   answers "no entry". The online path covers those.
3. **The Hebrew path has no offline fallback.** With no network, Hebrew says so.
4. **The online lookups leave the machine.** The word, and (if enabled) the verse
   context. This is stated in the README and in this note.
5. **WordNet has no frequency data.** The first synset sense is shown, which is not
   always the sense a Bible reader wants ("love" → *a beloved person* rather than
   *to love*). The other senses follow as extra lines in the tooltip.
6. **The Spanish bundle is small** because the upstream FreeDict `spa-eng` dictionary
   only has 4,502 headwords.
7. **The Chinese lookup unit is the character**, not the word: a Chinese reader gets
   the definition of the character under the pointer, not of the two-character word it
   belongs to.
8. **A lookup per new word** means a request per word hovered. The timeout is 4 s and
   the previous lookup is aborted; a very fast mouse over a paragraph still sends a
   request per word.

## 10. Files

| file | what |
|---|---|
| `src/dictionary.ts` | the provider interface, the registry, the stub provider, the state machine |
| `src/word.ts` | the pure word resolver and the DOM helpers |
| `src/App.tsx` | the hover, the tooltip, the `dictLang` setting |
| `src/i18n.ts` | the new strings in the four UI locales |
| `src/api.d.ts` | the IPC surface (`dictLookup`, `dictCancel`, `dictConfig`) |
| `electron/dictionary.cjs` | the online lookup + the offline fallback + the IPC handlers |
| `electron/main.cjs` | the `dict:lookup` and `dict:cancel` handlers (the upstream request is aborted here) |
| `electron/preload.cjs` | the `dictCancel` bridge |
| `electron/data/` | the four bundled glossaries with their licences |
| `scripts/build-glossaries.mjs` | the reproducible download + subset script |
| `package.json` | the packaging list: `LICENSE` and `LICENSES.md` ship with the installer |
| `tests/word-resolve.test.mjs` | the word resolution tests |
| `tests/dictionary.test.mjs` | the provider, the pair list and the state machine tests |
| `tests/dictionary-backend.test.mjs` | the backend decision table, offline |
| `tests/licence-drift.test.mjs` | the licence paperwork against the shipped data |
| `tests/packaging.test.mjs` | the packaging list against electron-builder's own matcher |
| `LICENSES.md` | every bundled source, its licence and its attribution |
| `README.md` | the dictionary section and the privacy note |
