export type VoiceOption = { id: string; locale: string; label: string };

export type Catalog = {
  translations: Record<
    string,
    { name: string; lang: string; dir?: string; license?: string; voices: VoiceOption[]; defaultVoice: string }
  >;
  systemLocale: string;
  preferredLanguages: string[];
  effectiveLocales: string[];
  defaults: { translation: string; voice: string; region: string };
  preferredVoice: Record<string, string>;
};

export type Book = {
  id: number;
  chapters: number;
  name: string;
  providerName: string;
  section: 'old' | 'new' | 'deutero';
};

export type BookList = { books: Book[] };

export type Verse = {
  verse: number;
  text: string;
  hasSuppliedWords: boolean;
  rawLen: number;
  removedSpaces: number;
};

export type ChapterResult = { verses: Verse[]; fromCache: boolean; fetchedAt: number };

export type Span = { charStart: number; charEnd: number; tMs: number; durMs: number };

export type SpeakResult = {
  audioBase64: string;
  durationMs: number;
  spans: Span[];
  unmapped: number;
  boundaryCount: number;
  trailingSilenceMs: number;
  source: 'memory' | 'disk' | 'network';
};

export type CacheStats = {
  root: string;
  capBytes: number;
  totalBytes: number;
  chapters: number;
  audio: number;
};

// ---- dictionary ----
// The shapes below mirror electron/dictionary.cjs. The renderer never fetches
// anything itself; it asks the main process over IPC.

export type DictPair = { from: string; to: string };
export type DictOrigin = 'online' | 'offline';
export type DictNotFound = 'no-entry' | 'no-data';
export type DictUnavailable = 'offline-no-bundle' | 'not-configured' | 'no-provider';

export type DictLookupResult =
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

export type DictConfig = {
  online: boolean;
  onlineLabel: string;
  endpoint: string | null;
  pairs: DictPair[];
  bundled: DictPair[];
  timeoutMs: number;
};

declare global {
  interface Window {
    api: {
      getCatalog(): Promise<Catalog>;
      getBooks(args: { translation: string }): Promise<BookList>;
      getChapter(args: { translation: string; book: number; chapter: number }): Promise<ChapterResult>;
      speak(args: { text: string; voice: string; locale: string; rate?: string }): Promise<SpeakResult>;
      dictLookup(args: {
        word: string;
        from: string;
        to: string;
        context?: string;
        /** lets the renderer cancel this request when the word changes */
        requestId?: string;
      }): Promise<DictLookupResult>;
      dictCancel(args: { requestId: string }): Promise<boolean>;
      dictConfig(): Promise<DictConfig>;
      cacheStats(): Promise<CacheStats>;
      clearCache(): Promise<CacheStats>;
    };
  }
}

export {};
