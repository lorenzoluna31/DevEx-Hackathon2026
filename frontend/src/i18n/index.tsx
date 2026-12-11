import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { en } from "./en";
import { es, type Messages } from "./es";

// The language of the interface. Spanish is the default; English holds the
// same keys, and the choice is kept in the browser.

export type Locale = "es" | "en";
export const LOCALES: readonly Locale[] = ["es", "en"];
export const DEFAULT_LOCALE: Locale = "es";

export const MESSAGES: Record<Locale, Messages> = { es, en };

const STORAGE_KEY = "onesign.locale";

function storedLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return LOCALES.find((locale) => locale === stored) ?? DEFAULT_LOCALE;
  } catch {
    // Storage can be refused (private mode, a sandboxed frame).
    return DEFAULT_LOCALE;
  }
}

type I18n = {
  locale: Locale;
  /** The words of the interface, in the current language. */
  t: Messages;
  setLocale(locale: Locale): void;
};

const I18nContext = createContext<I18n>({
  locale: DEFAULT_LOCALE,
  t: MESSAGES[DEFAULT_LOCALE],
  setLocale: () => {},
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setCurrent] = useState<Locale>(storedLocale);

  const setLocale = useCallback((next: Locale) => {
    setCurrent(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The choice then lasts for this visit only.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo(() => ({ locale, t: MESSAGES[locale], setLocale }), [locale, setLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

/** The words of the interface, in the current language. */
export function useT(): Messages {
  return useContext(I18nContext).t;
}

export type { Messages };
