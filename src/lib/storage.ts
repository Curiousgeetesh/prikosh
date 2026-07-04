/** localStorage-backed preferences: watchlist, theme, Explain mode, recent funds. */

export interface WatchItem {
  schemeCode: number;
  schemeName: string;
  addedAt: string;
}

const KEYS = {
  watchlist: 'kosh.watchlist.v1',
  theme: 'kosh.theme.v1',
  explain: 'kosh.explain.v1',
  recent: 'kosh.recent.v1',
} as const;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked — preferences just won't persist */
  }
}

export const storage = {
  getWatchlist: (): WatchItem[] => read(KEYS.watchlist, []),
  setWatchlist: (items: WatchItem[]) => write(KEYS.watchlist, items),

  getTheme: (): 'light' | 'dark' | null => read(KEYS.theme, null),
  setTheme: (t: 'light' | 'dark') => write(KEYS.theme, t),

  getExplainMode: (): boolean => read(KEYS.explain, true), // on by default — it's the point
  setExplainMode: (v: boolean) => write(KEYS.explain, v),

  getRecent: (): WatchItem[] => read(KEYS.recent, []),
  pushRecent: (item: Omit<WatchItem, 'addedAt'>) => {
    const rest = read<WatchItem[]>(KEYS.recent, []).filter(
      (r) => r.schemeCode !== item.schemeCode,
    );
    write(KEYS.recent, [{ ...item, addedAt: new Date().toISOString() }, ...rest].slice(0, 8));
  },
};
