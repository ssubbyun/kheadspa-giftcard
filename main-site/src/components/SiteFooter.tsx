import React from 'react';
import {
  EMAIL_DISPLAY,
  EMAIL_PLAIN_HREF,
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
  InstagramIcon,
  MaterialIcon,
  TikTokIcon,
  YouTubeIcon,
} from './Icons';

export default function SiteFooter({
  locale,
  isSubpage = false,
}: {
  locale: Locale;
  isSubpage?: boolean;
}) {
  const copy = LOCALE_COPY[locale];
  const homeHref = `/${locale}/`;
  const locationsHref = isSubpage ? `/${locale}/#locations` : '#locations';

  return (
    <footer className="cs-footer">
      <div className="cs-footer-inner cs-section-shell">
        <BrandWordmark
          href={homeHref}
          ariaLabel={copy.brandHomeAria}
          className="cs-wordmark cs-footer-wordmark"
        />

        <div className="cs-footer-contact">
          <a href={PHONE_HREF}>
            <MaterialIcon name="call" className="icon-call" />
            {PHONE_DISPLAY}
          </a>
          <a href={EMAIL_PLAIN_HREF}>
            <MaterialIcon name="mail" className="icon-mail" />
            {EMAIL_DISPLAY}
          </a>
          <a
            href={INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Instagram @kheadspawellness"
          >
            <InstagramIcon />
            @kheadspawellness
          </a>
          <a
            href={TIKTOK_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`TikTok ${TIKTOK_HANDLE}`}
          >
            <TikTokIcon />
            {TIKTOK_HANDLE}
          </a>
          <a
            href={YOUTUBE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`YouTube ${YOUTUBE_HANDLE}`}
          >
            <YouTubeIcon />
            {YOUTUBE_HANDLE}
          </a>
        </div>

        <nav className="cs-footer-links" aria-label={copy.footerLocationsAria}>
          {isSubpage && <a href={`/${locale}/#services`}>{copy.footerViewMenu}</a>}
          <a href={locationsHref}>{copy.navLocations}</a>
          <a href={GIFT_CARD_URL}>{copy.navGiftCards}</a>
        </nav>

        {!isSubpage && (
          <a className="cs-back-to-top" href="#top">
            {copy.backToTop}
            <MaterialIcon name="arrow_upward" className="icon-arrowUp" />
          </a>
        )}

        <p className="cs-footer-visual-note">{copy.footerDisclaimer}</p>
      </div>
    </footer>
  );
}
