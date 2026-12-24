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

---

## Attribution

### CC-CEDICT — Chinese → English

CC-CEDICT is a community maintained free Chinese-English dictionary published by MDBG.
Copyright © 1997-1998 Paul Andrew Denisowski and contributors. Licensed under the
Creative Commons Attribution-ShareAlike 4.0 International Public License (CC BY-SA 4.0).
Upstream: <https://www.mdbg.net/chinese/dictionary?page=cc-cedict>.

The bundle is a subset of CC-CEDICT and therefore shares alike: it is itself
CC BY-SA 4.0, and the share-alike obligation applies to the data file. The verbatim
upstream notice and the legal code of CC BY-SA 4.0 are in
`electron/data/cc-cedict-zh-hant-en.LICENSE.txt`.

### FreeDict fra-eng / spa-eng — French and Spanish → English

Both dictionaries come from the FreeDict project. Copyright © the FreeDict authors and
the original dictionary authors (1999 Horst Eyrmann; 2010 John Darrington; © 2017 the
FreeDict project). The dictionaries are available under the terms of the GNU General
Public License version 2 or any later version.

The per-dictionary licence is **not** assumed: the `COPYING` file that ships with each
dictionary in the `fd-dictionaries` repository is reproduced verbatim in
`electron/data/freedict-fra-eng.LICENSE.txt` and
`electron/data/freedict-spa-eng.LICENSE.txt`, together with the dictionary's `AUTHORS`
file.

### WordNet 3.0 — English → English

WordNet 3.0, Copyright 2006 by Princeton University. All rights reserved. Princeton
University grants permission to use, copy, modify and distribute the software and
database for any purpose and without fee or royalty, provided that the copyright
notice and the disclaimer appear on all copies. The licence is reproduced verbatim in
`electron/data/wordnet-3-0-en-en.LICENSE.txt` (upstream:
<https://wordnetcode.princeton.edu/3.0/LICENSE>).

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
every source and its licence.

| bundle | entries | raw JSON | gzip (shipped) |
|---|---|---|---|
| `cc-cedict-zh-hant-en` | 4,217 | 327 kB | 130 kB |
| `freedict-fra-eng` | 3,412 | 126 kB | 40 kB |
| `freedict-spa-eng` | 1,992 | 70 kB | 23 kB |
| `wordnet-3-0-en-en` | 2,850 | 336 kB | 120 kB |
| **total** | **12,471** | | **313 kB** |

The Chinese bundle holds single characters only, because a Chinese dictionary lookup
unit is the character; the Hebrew text is looked up character by character as well, but
Hebrew has no bundled glossary (see below).

The Spanish bundle is small because the upstream dictionary is small: FreeDict
`spa-eng` 0.3.1 has 4,502 headwords in total, and 1,992 of them occur in the Spanish
Bible. The French dictionary has 8,505 headwords, 3,412 of which occur in the French
Bible. WordNet has 147,000 lemmas, of which 2,850 occur in the English Bible.

## Hebrew

There is **no** bundled Hebrew glossary. The offline Hebrew sources that were
considered either do not carry a clean permissive grant or are too large to ship as a
subset; rather than bundle data with unclear terms, Hebrew is served by the online
lookup only, and the app says so plainly when the network is not there ("no offline
glossary for this language pair"). See the PR note for the details.

## No Greek

The catalogue has no Greek scripture, so no Greek dictionary is bundled or looked up.
