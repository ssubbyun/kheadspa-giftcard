'use client';

import React, { useEffect, useRef } from 'react';
import {
  EMAIL_DISPLAY,
  EMAIL_INQUIRY_HREF,
  GIFT_CARD_URL,
  INSTAGRAM_URL,
  LOCALE_COPY,
  Locale,
  PHONE_DISPLAY,
  PHONE_HREF,
  TIKTOK_HANDLE,
  TIKTOK_URL,
  YOUTUBE_HANDLE,
  YOUTUBE_URL,
} from '@/data/site-data';
import {
  BrandWordmark,
  CloseIcon,
  InstagramIcon,
  MaterialIcon,
  TikTokIcon,
  YouTubeIcon,
} from './Icons';

interface SiteHeaderProps {
  locale: Locale;
  isSubpage?: boolean;
  switchLocaleHref: string;
  mobileMenuOpen: boolean;
  onOpenMobileMenu: () => void;
  onCloseMobileMenu: () => void;
  onToggleTheme: () => void;
  onOpenBookingModal: () => void;
}

export default function SiteHeader({
  locale,
  isSubpage = false,
  switchLocaleHref,
  mobileMenuOpen,
  onOpenMobileMenu,
  onCloseMobileMenu,
  onToggleTheme,
  onOpenBookingModal,
}: SiteHeaderProps) {
  const copy = LOCALE_COPY[locale];
  const otherLocale: Locale = locale === 'en' ? 'ko' : 'en';
  const homeHref = `/${locale}/`;
  const treatmentsHref = isSubpage ? `/${locale}/#services` : '#services';
  const locationsHref = isSubpage ? `/${locale}/#locations` : '#locations';
  const contactHref = '#contact';
  const drawerId = `cs-mobile-navigation-${locale}`;
  const drawerTitleId = `${drawerId}-title`;
  const drawerPrefsId = `${drawerId}-title-preferences`;
  const drawerSocialId = `${drawerId}-title-social`;
  const modalId = `cs-location-action-${locale}`;

  const dialogRef = useRef<HTMLDialogElement>(null);
  const utilityRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const lastOffsetsRef = useRef<{ u: number; c: number }>({ u: -1, c: -1 });

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (mobileMenuOpen) {
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [mobileMenuOpen]);

  // Measure live sticky utility bar + header height into consumer-only offset tokens
  // (--k-measured-*) that are NEVER read by .cs-utility-bar-inner's min-height or height,
  // preventing ResizeObserver self-amplifying growth loops.
  useEffect(() => {
    const root = document.documentElement;
    const updateOffsets = () => {
      const utilityEl = utilityRef.current;
      const headerEl = headerRef.current;
      const utilityH =
        utilityEl && window.getComputedStyle(utilityEl).display !== 'none'
          ? Math.ceil(utilityEl.getBoundingClientRect().height)
          : 0;
      const headerH = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 82;
      const chromeOffset = utilityH + headerH;
      if (
        lastOffsetsRef.current.u !== utilityH ||
        lastOffsetsRef.current.c !== chromeOffset
      ) {
        lastOffsetsRef.current = { u: utilityH, c: chromeOffset };
        root.style.setProperty('--k-measured-utility-height', `${utilityH}px`);
        root.style.setProperty('--k-measured-chrome-offset', `${chromeOffset}px`);
      }
    };

    updateOffsets();
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => updateOffsets()) : null;
    if (ro) {
      if (utilityRef.current) ro.observe(utilityRef.current);
      if (headerRef.current) ro.observe(headerRef.current);
    }
    window.addEventListener('resize', updateOffsets);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateOffsets);
      root.style.removeProperty('--k-measured-utility-height');
      root.style.removeProperty('--k-measured-chrome-offset');
    };
  }, [isSubpage]);

  return (
    <>
      {!isSubpage && (
        <div className="cs-utility-bar" ref={utilityRef}>
          <nav className="cs-utility-bar-inner cs-section-shell" aria-label={copy.utilityAria}>
            <a href="#policies">
              <MaterialIcon name="info" className="icon-info" />
              <span>{copy.bookingPolicy}</span>
            </a>
            <a href={PHONE_HREF}>
              <MaterialIcon name="call" className="icon-call" />
              <span>{PHONE_DISPLAY}</span>
            </a>
            <a href={EMAIL_INQUIRY_HREF[locale]}>
              <MaterialIcon name="mail" className="icon-mail" />
              <span>{EMAIL_DISPLAY}</span>
            </a>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram @kheadspawellness"
            >
              <InstagramIcon />
              <span>@kheadspawellness</span>
            </a>
            <a
              href={TIKTOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`TikTok ${TIKTOK_HANDLE}`}
            >
              <TikTokIcon />
              <span>{TIKTOK_HANDLE}</span>
            </a>
            <a
              href={YOUTUBE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`YouTube ${YOUTUBE_HANDLE}`}
            >
              <YouTubeIcon />
              <span>YouTube</span>
            </a>
            <a href="#locations">
              <MaterialIcon name="location_on" className="icon-location" />
              <span>{copy.locationsBarText}</span>
            </a>
          </nav>
        </div>
      )}

      <header className="cs-header" ref={headerRef}>
        <BrandWordmark href={homeHref} ariaLabel={copy.brandHomeAria} />

        <nav className="cs-desktop-nav" aria-label={copy.mainNavAria}>
          <a href={treatmentsHref}>{copy.navTreatments}</a>
          <a href={locationsHref}>{copy.navLocations}</a>
          {!isSubpage && <a href={contactHref}>{copy.navContact}</a>}
          <a href={GIFT_CARD_URL}>{copy.navGiftCards}</a>
        </nav>

        <div className="cs-header-actions">
          <button
            className="cs-theme-toggle "
            type="button"
            aria-label={copy.themeLabel}
            title={copy.themeLabel}
            onClick={onToggleTheme}
          >
            <MaterialIcon name="light_mode" className="icon-lightMode cs-theme-icon-light" />
            <MaterialIcon name="dark_mode" className="icon-darkMode cs-theme-icon-dark" />
          </button>
          <a
            className="cs-language-switch"
            href={switchLocaleHref}
            hrefLang={otherLocale}
            lang={otherLocale}
            aria-label={copy.switchLangTitle}
            title={copy.switchLangTitle}
          >
            {copy.switchLangLabel}
          </a>
        </div>

        <div className="cs-mobile-nav">
          <a
            className="cs-mobile-gift-card-button"
            href={GIFT_CARD_URL}
            lang="en"
          >
            <span className="cs-mobile-gift-card-pill">Gift Card</span>
          </a>

          <button
            className="cs-mobile-nav-trigger"
            type="button"
            aria-label={copy.openMenuAria}
            aria-expanded={mobileMenuOpen}
            aria-controls={drawerId}
            onClick={onOpenMobileMenu}
          >
            <MaterialIcon name="menu" className="icon-menu" />
          </button>

          <dialog
            ref={dialogRef}
            className="cs-mobile-navigation-dialog"
            id={drawerId}
            aria-labelledby={drawerTitleId}
            onCancel={(e) => {
              e.preventDefault();
              onCloseMobileMenu();
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                onCloseMobileMenu();
              }
            }}
          >
            <div className="cs-mobile-drawer">
              <div className="cs-mobile-drawer-header">
                <h2 id={drawerTitleId} tabIndex={-1}>
                  {copy.drawerTitle}
                </h2>
                <button
                  className="cs-mobile-drawer-close"
                  type="button"
                  aria-label={copy.closeMenuAria}
                  onClick={onCloseMobileMenu}
                >
                  <CloseIcon />
                </button>
              </div>

              <nav className="cs-mobile-drawer-nav" aria-label={copy.mainNavAria}>
                <a href={treatmentsHref} onClick={onCloseMobileMenu}>
                  <span>{copy.navTreatments}</span>
                  <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                </a>
                <a href={locationsHref} onClick={onCloseMobileMenu}>
                  <span>{copy.navLocations}</span>
                  <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                </a>
                {!isSubpage && (
                  <a href={contactHref} onClick={onCloseMobileMenu}>
                    <span>{copy.navContact}</span>
                    <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                  </a>
                )}
                <a href={GIFT_CARD_URL} onClick={onCloseMobileMenu}>
                  <span>{copy.navGiftCards}</span>
                  <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                </a>
              </nav>

              <section className="cs-mobile-drawer-preferences" aria-labelledby={drawerPrefsId}>
                <h3 id={drawerPrefsId}>{copy.drawerPreferences}</h3>
                <div className="cs-mobile-drawer-setting">
                  <span>{copy.drawerAppearance}</span>
                  <button
                    className="cs-theme-toggle cs-mobile-drawer-theme"
                    type="button"
                    aria-label={copy.themeLabel}
                    title={copy.themeLabel}
                    onClick={onToggleTheme}
                  >
                    <MaterialIcon name="light_mode" className="icon-lightMode cs-theme-icon-light" />
                    <MaterialIcon name="dark_mode" className="icon-darkMode cs-theme-icon-dark" />
                  </button>
                </div>
                <a
                  className="cs-mobile-drawer-setting cs-mobile-drawer-language"
                  href={switchLocaleHref}
                  hrefLang={otherLocale}
                  lang={otherLocale}
                  aria-label={copy.switchLangTitle}
                  title={copy.switchLangTitle}
                >
                  <span>{copy.switchLangLabel}</span>
                  <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                </a>
              </section>

              <section className="cs-mobile-drawer-preferences cs-mobile-drawer-social" aria-labelledby={drawerSocialId}>
                <h3 id={drawerSocialId}>{copy.drawerSocialTitle}</h3>
                <div className="cs-mobile-drawer-social-links">
                  <a
                    href={INSTAGRAM_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagram @kheadspawellness"
                  >
                    <InstagramIcon />
                    <span>Instagram (@kheadspawellness)</span>
                  </a>
                  <a
                    href={TIKTOK_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`TikTok ${TIKTOK_HANDLE}`}
                  >
                    <TikTokIcon />
                    <span>TikTok ({TIKTOK_HANDLE})</span>
                  </a>
                  <a
                    href={YOUTUBE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`YouTube ${YOUTUBE_HANDLE}`}
                  >
                    <YouTubeIcon />
                    <span>YouTube ({YOUTUBE_HANDLE})</span>
                  </a>
                </div>
              </section>

              <div className="cs-mobile-drawer-booking">
                <button
                  className="cs-button cs-button-outline-primary"
                  type="button"
                  aria-haspopup="dialog"
                  aria-controls={modalId}
                  onClick={() => {
                    onCloseMobileMenu();
                    onOpenBookingModal();
                  }}
                >
                  <MaterialIcon name="call" className="icon-call" />
                  <span>{copy.callUs}</span>
                </button>
                <button
                  className="cs-button cs-button-outline-primary"
                  type="button"
                  aria-haspopup="dialog"
                  aria-controls={modalId}
                  onClick={() => {
                    onCloseMobileMenu();
                    onOpenBookingModal();
                  }}
                >
                  <span>{copy.bookNow}</span>
                </button>
                <a className="cs-button cs-button-primary" href={GIFT_CARD_URL}>
                  <span>{copy.giftCardsButton}</span>
                  <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                </a>
              </div>
            </div>
          </dialog>
        </div>
      </header>
    </>
  );
}
