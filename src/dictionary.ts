// The dictionary provider layer.
//
// The UI never learns where a definition came from: it asks a
// `DictionaryProvider` for a word in a language pair and renders whatever
// comes back. A chosen data source (online API, bundled offline glossary,
// or both) is just another implementation registered here.
//
// The app ships one implementation, `createAppProvider`, which talks to the
// Electron main process over IPC: the main process runs the online lookup and
// falls back to the bundled offline glossaries. `createStubProvider` is the
// placeholder used when no provider is registered (tests, or a build without
// the dictionary backend) and always answers "no data installed".

import type { Catalog } from './api';

/** A source language and a target language, e.g. { from: 'zh-Hant', to: 'en' }. */
export type DictPair = { from: string; to: string };

/** Where a definition came from. */
export type DictOrigin = 'online' | 'offline';

export type DictEntry = {
  word: string;
  /** the translation or definition */
  gloss: string;
  pair: DictPair;
  /** label of where it came from, for the UI */
  source?: string;
  /** optional extra lines (e.g. a second sense) */
  extra?: string[];
  /** online hit or offline glossary hit */
  origin?: DictOrigin;
};

/** Why there is no entry. */
export type DictNotFound = 'no-entry' | 'no-data';
/** Why no lookup could even be attempted. */
export type DictUnavailable = 'offline-no-bundle' | 'not-configured' | 'no-provider';

export type DictLookup =
  | { kind: 'entry'; entry: DictEntry }
  | { kind: 'notfound'; reason?: DictNotFound }
  | { kind: 'unavailable'; reason: DictUnavailable; message?: string }
  | { kind: 'error'; message: string };

export interface DictionaryProvider {
  id: string;
  label: string;
  /** which pairs this provider can serve */
  pairs: DictPair[];
  lookup(word: string, pair: DictPair, signal?: AbortSignal): Promise<DictLookup>;
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const providers: DictionaryProvider[] = [];

/** Register (or replace) a provider. */
export function registerProvider(provider: DictionaryProvider): void {
  const i = providers.findIndex((p) => p.id === provider.id);
  if (i >= 0) providers[i] = provider;
  else providers.push(provider);
}

export function unregisterProvider(id: string): void {
  const i = providers.findIndex((p) => p.id === id);
  if (i >= 0) providers.splice(i, 1);
}

export function listProviders(): DictionaryProvider[] {
  return [...providers];
}

export function samePair(a: DictPair, b: DictPair): boolean {
  return a.from === b.from && a.to === b.to;
}

/** The provider that can serve a pair, or null when none can. */
export function providerFor(pair: DictPair): DictionaryProvider | null {
  return providers.find((p) => p.pairs.some((q) => samePair(q, pair))) ?? null;
}

/** Is this pair actually servable? A pair with no provider is not available. */
export function pairAvailable(pair: DictPair): boolean {
  return providerFor(pair) !== null;
}

// ---------------------------------------------------------------------------
// Scripture languages
// ---------------------------------------------------------------------------

/** The language names in their own language, for the settings list. */
export const SCRIPTURE_LANG_LABELS: Record<string, string> = {
  'zh-Hant': '繁體中文',
  en: 'English',
  es: 'Español',
  fr: 'Français',
  he: 'עברית',
};

/** Canonical order of the scripture languages the app ships. */
export const SCRIPTURE_LANGUAGE_ORDER = ['zh-Hant', 'en', 'es', 'fr', 'he'];

/** The distinct languages of the catalogue's translations. */
export function scriptureLanguages(catalog: Catalog | null): string[] {
  if (!catalog) return [];
  const found = new Set<string>();
  for (const meta of Object.values(catalog.translations)) {
    if (meta?.lang) found.add(meta.lang);
  }
  return [...found].sort((a, b) => {
    const ia = SCRIPTURE_LANGUAGE_ORDER.indexOf(a);
    const ib = SCRIPTURE_LANGUAGE_ORDER.indexOf(b);
    if (ia < 0 && ib < 0) return a.localeCompare(b);
    if (ia < 0) return 1;
    if (ib < 0) return -1;
    return ia - ib;
  });
}

export type DictTarget = {
  /** the target language code */
  lang: string;
  /** the language name in its own language */
  label: string;
  pair: DictPair;
  /** whether a provider can serve this pair today */
  available: boolean;
};

/**
 * The list of target languages for a source language, with an honest
 * availability flag: a pair with no provider is reported as unavailable
 * rather than pretending to work.
 */
export function dictTargets(langs: string[], from: string): DictTarget[] {
  return langs.map((lang) => {
    const pair = { from, to: lang };
    return {
      lang,
      label: SCRIPTURE_LANG_LABELS[lang] ?? lang,
      pair,
      available: pairAvailable(pair),
    };
  });
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/**
 * The placeholder provider: it serves every pair of the given languages and
 * always answers "no dictionary installed". It exists so the UI is complete
 * and every state is reachable before a data source is wired in.
 */
export function createStubProvider(langs: string[]): DictionaryProvider {
  const pairs: DictPair[] = [];
  for (const from of langs) for (const to of langs) pairs.push({ from, to });
  return {
    id: 'stub',
    label: 'No dictionary installed',
    pairs,
    async lookup(): Promise<DictLookup> {
      return { kind: 'notfound', reason: 'no-data' };
    },
  };
}

/** The IPC result shapes, mirrored from electron/dictionary.cjs. */
export type DictIpcResult =
  | {
      status: 'entry';
      origin: DictOrigin;
      word: string;
      gloss: string;
      source: string;
      extra?: string[];
      pair: DictPair;
    }
  | { status: 'notfound'; origin: DictOrigin; word: string; pair: DictPair; reason?: DictNotFound }
  | { status: 'unavailable'; reason: DictUnavailable; word: string; pair: DictPair; message?: string }
  | { status: 'error'; word: string; pair: DictPair; message: string };

export type DictIpcConfig = {
  /** is the online lookup enabled? */
  online: boolean;
  /** label of the online source, e.g. "Wiktionary (online)" */
  onlineLabel: string;
  /** the endpoint in use, for display */
  endpoint: string | null;
  /** the pairs that can be served at all */
  pairs: DictPair[];
  /** the pairs a bundled offline glossary covers */
  bundled: DictPair[];
  timeoutMs: number;
};

function fromIpc(res: DictIpcResult): DictLookup {
  switch (res.status) {
    case 'entry':
      return {
        kind: 'entry',
        entry: {
          word: res.word,
          gloss: res.gloss,
          pair: res.pair,
          source: res.source,
          extra: res.extra,
          origin: res.origin,
        },
      };
    case 'notfound':
      return { kind: 'notfound', reason: res.reason ?? 'no-entry' };
    case 'unavailable':
      return { kind: 'unavailable', reason: res.reason, message: res.message };
    case 'error':
      return { kind: 'error', message: res.message };
  }
}

/**
 * The provider the app uses: it asks the Electron main process, which runs
 * the online lookup and falls back to the bundled offline glossaries. The
 * renderer never fetches anything itself.
 *
 * When the signal aborts (the word changed), the request is cancelled in the
 * main process too - a superseded word does not keep a request alive until the
 * timeout. The renderer does not wait for the main process to acknowledge the
 * cancellation: the abort settles the lookup at once, whether or not the IPC
 * call ever answers.
 */
export function createAppProvider(config: DictIpcConfig): DictionaryProvider {
  let counter = 0;
  return {
    id: 'app',
    label: config.online ? config.onlineLabel : 'Offline glossary',
    pairs: config.pairs,
    async lookup(word, pair, signal): Promise<DictLookup> {
      const requestId = `d${Date.now().toString(36)}-${(counter++).toString(36)}`;
      const abortError = () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        return err;
      };
      const cancel = () => {
        void window.api.dictCancel?.({ requestId }).catch(() => {});
      };
      if (signal?.aborted) {
        cancel();
        throw abortError();
      }
      // The abort has to settle the lookup even when the IPC promise never
      // does: a cancelled request must not keep the renderer waiting.
      let onAbort: (() => void) | null = null;
      const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => {
          cancel();
          reject(abortError());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
      });
      try {
        const pending = window.api.dictLookup({
          word,
          from: pair.from,
          to: pair.to,
          requestId,
        });
        const res = await (signal ? Promise.race([pending, aborted]) : pending);
        if (signal?.aborted) throw abortError();
        return fromIpc(res);
      } finally {
        if (onAbort) signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// The tooltip state machine
// ---------------------------------------------------------------------------

export type DictState =
  | { kind: 'idle' }
  | { kind: 'loading'; word: string; pair: DictPair }
  | { kind: 'entry'; word: string; entry: DictEntry }
  | { kind: 'notfound'; word: string; pair: DictPair; reason: DictNotFound }
  | { kind: 'unavailable'; word: string; pair: DictPair; reason: DictUnavailable; message?: string }
  | { kind: 'error'; word: string; pair: DictPair; message: string };

export type DictListener = (state: DictState) => void;

/**
 * Drives the lookup and the tooltip states.
 *
 * Only one lookup is in flight at a time: a new request aborts the previous
 * one, and an answer that arrives after the word changed is dropped, so a
 * stale answer is never painted. The abort signal also reaches the provider,
 * which cancels the request in the main process - a superseded word does not
 * keep a request alive until the timeout.
 */
export class DictionaryController {
  private state: DictState = { kind: 'idle' };
  private seq = 0;
  private pending: AbortController | null = null;
  private listeners = new Set<DictListener>();

  getState(): DictState {
    return this.state;
  }

  subscribe(listener: DictListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private set(state: DictState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }

  /** Stop everything and go back to idle. */
  cancel(): void {
    this.seq++;
    this.pending?.abort();
    this.pending = null;
    this.set({ kind: 'idle' });
  }

  /** Look a word up. Resolves once the answer has been applied (or dropped). */
  async request(word: string, pair: DictPair): Promise<void> {
    const provider = providerFor(pair);
    const seq = ++this.seq;
    this.pending?.abort();
    this.pending = null;

    if (!provider) {
      this.set({ kind: 'unavailable', word, pair, reason: 'no-provider' });
      return;
    }

    const abort = new AbortController();
    this.pending = abort;
    this.set({ kind: 'loading', word, pair });

    let result: DictLookup;
    try {
      result = await provider.lookup(word, pair, abort.signal);
    } catch (e) {
      if (seq !== this.seq) return; // a newer request won: drop this answer
      const message = e instanceof Error ? e.message : String(e);
      if ((e as Error)?.name === 'AbortError') return;
      this.set({ kind: 'error', word, pair, message });
      return;
    }

    if (seq !== this.seq) return; // stale answer: never painted
    this.pending = null;

    switch (result.kind) {
      case 'entry':
        this.set({ kind: 'entry', word, entry: result.entry });
        return;
      case 'notfound':
        this.set({ kind: 'notfound', word, pair, reason: result.reason ?? 'no-entry' });
        return;
      case 'unavailable':
        this.set({ kind: 'unavailable', word, pair, reason: result.reason, message: result.message });
        return;
      case 'error':
        this.set({ kind: 'error', word, pair, message: result.message });
    }
  }
}
