# Licences of the bundled data

The app code is MIT — see [LICENSE](LICENSE). **That licence covers the code only.**

The dictionary data in `electron/data/` is third-party work under its own licences.
Every bundle ships with its own licence file (`<bundle>.LICENSE.txt`) and its own
attribution file (`<bundle>.ATTRIBUTION.txt`). They are separate works:

- the MIT licence of the app does **not** extend to the data files;
- the licences of the data files do **not** extend to the app code.

| bundle | pair | source | licence |
|---|---|---|---|
| `cc-cedict-zh-hant-en.json.gz` | Chinese (zh-Hant) → English | CC-CEDICT 1.0 | CC BY-SA 4.0 |
| `freedict-fra-eng.json.gz` | French → English | FreeDict fra-eng 0.4.1 | GPL-2.0-or-later (the dictionary's own `COPYING`) |
| `freedict-spa-eng.json.gz` | Spanish → English | FreeDict spa-eng 0.3.1 | GPL-2.0-or-later (the dictionary's own `COPYING`) |
| `wordnet-3-0-en-en.json.gz` | English → English | WordNet 3.0 | the Princeton University WordNet licence |

## What ships where

The legal notices are part of the installer, not of the repository only:

- this file (`LICENSES.md`) and the app's own MIT `LICENSE` are in the
  `build.files` list of `package.json`, so they are in the installer;
- every `.json.gz` ships next to its own `<bundle>.LICENSE.txt` (the licence
  text, verbatim) and `<bundle>.ATTRIBUTION.txt` (who made it, where it came
  from, what it is licensed under).

`tests/packaging.test.mjs` checks this against electron-builder's own file
matcher, and `tests/licence-drift.test.mjs` checks that the documents and the
data files keep telling the same story.

---

## Attribution

### CC-CEDICT — Chinese → English

CC-CEDICT is a community maintained free Chinese-English dictionary published by MDBG.
Copyright © 1997-1998 Paul Andrew Denisowski and contributors. Licensed under the
Creative Commons Attribution-ShareAlike 4.0 International Public License (CC BY-SA 4.0).
Upstream: <https://www.mdbg.net/chinese/dictionary?page=cc-cedict>.

The bundle is a subset of CC-CEDICT and therefore shares alike: it is itself
CC BY-SA 4.0, and the share-alike obligation applies to the data file. The verbatim
upstream notice **and** the full legal code of the Creative Commons
Attribution-ShareAlike 4.0 International Public License
(<https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt>) are in
`electron/data/cc-cedict-zh-hant-en.LICENSE.txt`. The legal code is not just the
name of the licence: it is the whole text, from its preamble ("Creative Commons
Corporation ... is not a law firm") to its last section ("Section 8 --
Interpretation."). The build script refuses to write a bundle whose legal code did
not download correctly, and `tests/licence-drift.test.mjs` fails if the code ever
goes missing from the shipped file.

`electron/data/cc-cedict-zh-hant-en.ATTRIBUTION.txt` names the same things:
the upstream page, the URL the file was fetched from, the URL the legal code was
fetched from and the sha256 of the source file.

### FreeDict fra-eng / spa-eng — French and Spanish → English

Both dictionaries come from the FreeDict project. The dictionaries are available under
the terms of the GNU General Public License version 2 or any later version.

The `fra-eng` dictionary's own `AUTHORS` file, reproduced in
`electron/data/freedict-fra-eng.LICENSE.txt`, reads:

```
Horst Eyermann (2000)
Michael Bunk (2005)
John Darrington (2010)
```

The `spa-eng` dictionary ships an **empty** `AUTHORS` file, so nothing is claimed for it
beyond the FreeDict project copyright.

The per-dictionary licence is **not** assumed: the `COPYING` file that ships with each
dictionary in the `fd-dictionaries` repository is reproduced verbatim in
`electron/data/freedict-fra-eng.LICENSE.txt` and
`electron/data/freedict-spa-eng.LICENSE.txt`, together with the dictionary's `AUTHORS`
file.

The build is **pinned** to a commit of `fd-dictionaries`, so the subset is cut from
exactly the bytes that are attributed:

| dictionary | pinned commit | release |
|---|---|---|
| `fra-eng` | `fd-dictionaries@d19813107a6d3016256376f01fa8e5f1f9f92cb2` ("new versions of nld-deu and fra-eng", 2018-08-11 — the commit that published 0.4.1) | 0.4.1 |
| `spa-eng` | `fd-dictionaries@f1df87f65074c8014814b2aa99530a1d643d1179` ("update spa-eng and eng-spa headers", 2019-04-30 — the last change to `spa-eng`) | 0.3.1 |

The files at those commits are byte-identical to the ones in the official release
archives (`freedict-fra-eng-0.4.1.src.tar.xz`, `freedict-spa-eng-0.3.1.src.tar.xz`);
the sha256 of each source file is recorded in the bundle metadata and in the attribution
file.

Every attribution names where its bytes came from, so nothing is taken on trust:

| file | fetched from |
|---|---|
| `fra-eng.tei` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/d19813107a6d3016256376f01fa8e5f1f9f92cb2/fra-eng/fra-eng.tei` |
| `fra-eng` `COPYING` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/d19813107a6d3016256376f01fa8e5f1f9f92cb2/fra-eng/COPYING` |
| `fra-eng` `AUTHORS` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/d19813107a6d3016256376f01fa8e5f1f9f92cb2/fra-eng/AUTHORS` |
| `spa-eng.tei` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/f1df87f65074c8014814b2aa99530a1d643d1179/spa-eng/spa-eng.tei` |
| `spa-eng` `COPYING` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/f1df87f65074c8014814b2aa99530a1d643d1179/spa-eng/COPYING` |
| `spa-eng` `AUTHORS` | `https://raw.githubusercontent.com/freedict/fd-dictionaries/f1df87f65074c8014814b2aa99530a1d643d1179/spa-eng/AUTHORS` |

The same URLs are the ones `scripts/build-glossaries.mjs` downloads; the release
pages (<https://download.freedict.org/dictionaries/fra-eng/0.4.1/> and
<https://download.freedict.org/dictionaries/spa-eng/0.3.1/>) are named in the
attribution as the upstream of the dictionary itself.

### WordNet 3.0 — English → English

WordNet 3.0, Copyright 2006 by Princeton University. All rights reserved. Princeton
University grants permission to use, copy, modify and distribute the software and
database for any purpose and without fee or royalty, provided that the copyright
notice and the disclaimer appear on all copies. The licence is reproduced verbatim in
`electron/data/wordnet-3-0-en-en.LICENSE.txt` (upstream:
<https://wordnetcode.princeton.edu/3.0/LICENSE>). That file is the only place the
notice lives: `electron/data/wordnet-3-0-en-en.ATTRIBUTION.txt` points at it by
name, and it names the URL the notice was fetched from.

The bundled definitions are taken from the WordNet 3.0 database files (`data.noun`,
`data.verb`, `data.adj`, `data.adv`) via `index.*`.

---

## What the bundles contain

The bundles are **subsets**: only the words that actually occur in the Bible. The
vocabulary list is produced by the app's own scripture source (bolls.life, the same
translations the app ships), so the subsets are reproducible:

```
node scripts/build-glossaries.mjs
```

The script downloads every chapter of the matching translation, tokenizes it, and keeps
only the dictionary entries whose headword occurs in that text. The script header names
every source and its licence. The rebuild is deterministic: the same sources give the
same bytes, so the numbers below can be recomputed from the shipped files.

| bundle | entries | raw JSON | gzip (shipped) |
|---|---|---|---|
| `cc-cedict-zh-hant-en` | 4,217 | 327 kB | 130 kB |
| `freedict-fra-eng` | 3,412 | 126 kB | 41 kB |
| `freedict-spa-eng` | 1,992 | 70 kB | 23 kB |
| `wordnet-3-0-en-en` | 6,551 | 776 kB | 262 kB |
| **total** | **16,172** | | **456 kB** |

The Chinese bundle holds single characters only, because a Chinese dictionary lookup
unit is the character; the Hebrew text is looked up character by character as well, but
Hebrew has no bundled glossary (see below).

The Spanish bundle is small because the upstream dictionary is small: FreeDict
`spa-eng` 0.3.1 has 4,502 headwords in total, and 1,992 of them occur in the Spanish
Bible. The French dictionary has 8,505 headwords, 3,412 of which occur in the French
Bible. WordNet 3.0 has 147,306 distinct lemmas across its four index files, of which
6,551 occur in the English Bible.

## Hebrew

There is **no** bundled Hebrew glossary. The offline Hebrew sources that were
considered either do not carry a clean permissive grant or are too large to ship as a
subset; rather than bundle data with unclear terms, Hebrew is served by the online
lookup only, and the app says so plainly when the network is not there ("no offline
glossary for this language pair"). See the PR note for the details.

## No Greek

The catalogue has no Greek scripture, so no Greek dictionary is bundled or looked up.
