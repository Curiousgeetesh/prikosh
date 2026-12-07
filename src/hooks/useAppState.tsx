/**
 * App-wide state: theme, Explain mode, watchlist - one context, localStorage-backed.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { storage, type WatchItem } from '../lib/storage';

interface AppState {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  explainMode: boolean;
  toggleExplainMode: () => void;
  watchlist: WatchItem[];
  isWatched: (schemeCode: number) => boolean;
  toggleWatch: (schemeCode: number, schemeName: string) => void;
  /** Explain lines and navigation in English or Hindi */
  lang: 'en' | 'hi';
  toggleLang: () => void;
}

const LANG_KEY = 'prikosh.lang';

function initialLang(): 'en' | 'hi' {
  try {
    return window.localStorage.getItem(LANG_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

const Ctx = createContext<AppState | null>(null);

function initialTheme(): 'light' | 'dark' {
  const saved = storage.getTheme();
  if (saved) return saved;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [explainMode, setExplainMode] = useState<boolean>(storage.getExplainMode);
  const [watchlist, setWatchlist] = useState<WatchItem[]>(storage.getWatchlist);
  const [lang, setLang] = useState<'en' | 'hi'>(initialLang);

  useEffect(() => {
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
    try {
      window.localStorage.setItem(LANG_KEY, lang);
    } catch {
      // storage unavailable: the choice lasts for this visit
    }
  }, [lang]);

  const toggleLang = useCallback(() => setLang((l) => (l === 'hi' ? 'en' : 'hi')), []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    storage.setTheme(theme);
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  const toggleExplainMode = useCallback(
    () =>
      setExplainMode((v) => {
        storage.setExplainMode(!v);
        return !v;
      }),
    [],
  );

  const toggleWatch = useCallback((schemeCode: number, schemeName: string) => {
    setWatchlist((prev) => {
      const next = prev.some((w) => w.schemeCode === schemeCode)
        ? prev.filter((w) => w.schemeCode !== schemeCode)
        : [{ schemeCode, schemeName, addedAt: new Date().toISOString() }, ...prev];
      storage.setWatchlist(next);
      return next;
    });
  }, []);

  const isWatched = useCallback(
    (schemeCode: number) => watchlist.some((w) => w.schemeCode === schemeCode),
    [watchlist],
  );

  const value = useMemo(
    () => ({ theme, toggleTheme, explainMode, toggleExplainMode, watchlist, isWatched, toggleWatch, lang, toggleLang }),
    [theme, toggleTheme, explainMode, toggleExplainMode, watchlist, isWatched, toggleWatch, lang, toggleLang],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppState(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider');
  return ctx;
}
