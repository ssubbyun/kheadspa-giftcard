import React from 'react';
import type { Metadata } from 'next';
import { GIFT_CARD_URL, LOCALE_COPY, STUDIOS } from '@/data/site-data';
import { BrandWordmark, MaterialIcon } from '@/components/Icons';
import SiteFooter from '@/components/SiteFooter';

export const metadata: Metadata = {
  title: 'Page Not Found | K-headspa & wellness',
  description:
    'The requested page could not be found. Return to K-headspa & wellness home, explore treatments, or book a studio in Manhattan, Norwood, or Fort Lee.',
  robots: { index: false, follow: true },
};

export default function NotFoundPage() {
  const copy = LOCALE_COPY.en;

  return (
    <div className="customer-site cs-location-landing" id="top">
      <header className="cs-header">
        <BrandWordmark href="/en/" ariaLabel={copy.brandHomeAria} />
        <nav className="cs-desktop-nav" aria-label={copy.mainNavAria}>
          <a href="/en/#services">{copy.navTreatments}</a>
          <a href="/en/#locations">{copy.navLocations}</a>
          <a href={GIFT_CARD_URL}>{copy.navGiftCards}</a>
        </nav>
        <div className="cs-header-actions">
          <a className="cs-language-switch" href="/ko/" hrefLang="ko" lang="ko">
            KO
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
        </div>
      </header>

      <main className="cs-not-found-main">
        <div className="cs-section-shell">
          <section className="cs-not-found-card" aria-labelledby="cs-not-found-title">
            <p className="cs-not-found-eyebrow">404 · Page Not Found</p>
            <h1 className="cs-not-found-title" id="cs-not-found-title">
              We couldn’t find that page.
            </h1>
            <p className="cs-not-found-desc">
              The link may have moved or been mistyped. Explore our Korean head spa, facial,
              aroma, and body treatments, or visit one of our studios below.
            </p>
            <p className="cs-not-found-desc" lang="ko">
              요청하신 페이지를 찾을 수 없습니다. 아래 버튼으로 홈페이지, 시술 프로그램, 기프트
              카드 또는 지점 안내 페이지로 이동해 주세요.
            </p>

            <div className="cs-not-found-actions">
              <a className="cs-button cs-button-primary" href="/en/">
                <span>English Home</span>
                <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
              </a>
              <a className="cs-button cs-button-outline-primary" href="/ko/" lang="ko">
                <span>한국어 홈</span>
                <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
              </a>
              <a className="cs-button cs-button-outline-primary" href="/en/#services">
                <span>View Treatments</span>
              </a>
              <a className="cs-button cs-button-outline-primary" href={GIFT_CARD_URL}>
                <span>Gift Cards</span>
              </a>
            </div>

            <div className="cs-not-found-studios">
              {STUDIOS.map((studio) => (
                <a
                  key={studio.id}
                  className="cs-not-found-studio-link"
                  href={`/en/locations/${studio.id}/`}
                >
                  <strong>{studio.name.en}</strong>
                  <span>{studio.address}</span>
                </a>
              ))}
            </div>
          </section>
        </div>
      </main>

      <SiteFooter locale="en" isSubpage />
    </div>
  );
}
