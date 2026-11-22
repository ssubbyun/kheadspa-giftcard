'use client';

import { useCallback, useSyncExternalStore } from 'react';

const LANG_STORAGE_KEY = 'kheadspa_lang';
const LANG_EVENT_NAME = 'kheadspa-lang-change';

function subscribeLang(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === LANG_STORAGE_KEY) cb();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(LANG_EVENT_NAME, cb);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(LANG_EVENT_NAME, cb);
  };
}

function getLangSnapshot(): 'ko' | 'en' {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'ko' ? 'ko' : 'en';
  } catch {
    return 'en';
  }
}

export function setPersistedLang(next: 'ko' | 'en'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new Event(LANG_EVENT_NAME));
}

export function usePersistedLang(): ['ko' | 'en', (next: 'ko' | 'en') => void] {
  const lang = useSyncExternalStore<'ko' | 'en'>(
    subscribeLang,
    getLangSnapshot,
    () => 'en'
  );
  const setLang = useCallback((next: 'ko' | 'en') => {
    setPersistedLang(next);
  }, []);
  return [lang, setLang];
}
