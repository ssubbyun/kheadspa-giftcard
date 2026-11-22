'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { Locale } from '@/data/site-data';
import SiteHeader from './SiteHeader';
import SiteFooter from './SiteFooter';
import LocationActionDialog from './LocationActionDialog';

const THEME_STORAGE_KEY = 'k-headspa-color-mode';
const THEME_CHANGE_EVENT = 'k-headspa-color-mode-change';

const BookingModalContext = createContext<() => void>(() => {});

export function useBookingModal(): () => void {
  return useContext(BookingModalContext);
}

interface SiteInteractiveShellProps {
  locale: Locale;
  isSubpage?: boolean;
  switchLocaleHref: string;
  children: React.ReactNode;
}

export default function SiteInteractiveShell({
  locale,
  isSubpage = false,
  switchLocaleHref,
  children,
}: SiteInteractiveShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') {
          document.documentElement.dataset.theme = stored;
        }
      } catch {
        // Ignore storage read errors in restricted contexts
      }
    };
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const handleToggleTheme = () => {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const nextMode = current === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = nextMode;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextMode);
    } catch {
      // Ignore storage write errors
    }
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: nextMode }));
  };

  const openBookingModal = () => setBookingModalOpen(true);

  return (
    <BookingModalContext.Provider value={openBookingModal}>
      <div
        className={isSubpage ? 'customer-site cs-location-landing' : 'customer-site'}
        id="top"
        lang={locale}
      >
        <SiteHeader
          locale={locale}
          isSubpage={isSubpage}
          switchLocaleHref={switchLocaleHref}
          mobileMenuOpen={mobileMenuOpen}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onCloseMobileMenu={() => setMobileMenuOpen(false)}
          onToggleTheme={handleToggleTheme}
          onOpenBookingModal={openBookingModal}
        />

        {children}

        <SiteFooter locale={locale} isSubpage={isSubpage} />

        <LocationActionDialog
          locale={locale}
          isSubpage={isSubpage}
          isOpen={bookingModalOpen}
          onOpen={openBookingModal}
          onClose={() => setBookingModalOpen(false)}
        />
      </div>
    </BookingModalContext.Provider>
  );
}
