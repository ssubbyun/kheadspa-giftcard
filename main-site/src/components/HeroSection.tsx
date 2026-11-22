import React from 'react';
import {
  GIFT_CARD_URL,
  HERO_IMAGE_SRC,
  HERO_IMAGE_SRCSET,
  LOCALE_COPY,
  Locale,
  STUDIOS,
} from '@/data/site-data';
import { MaterialIcon } from './Icons';

export default function HeroSection({ locale }: { locale: Locale }) {
  const copy = LOCALE_COPY[locale];

  return (
    <section className="cs-hero" aria-labelledby="cs-hero-title">
      <div className="cs-hero-copy">
        <h1 id="cs-hero-title">{copy.heroTitle}</h1>
        <p className="cs-hero-tagline">{copy.heroTagline}</p>
        <p className="cs-hero-body">{copy.heroBody}</p>
        <div className="cs-hero-actions">
          <a className="cs-button cs-button-outline-primary" href="#services">
            {copy.heroViewTreatments}
            <MaterialIcon name="arrow_downward" className="icon-arrowDown" />
          </a>

          <div className="cs-hero-book-actions">
            <details className="cs-hero-book-picker">
              <summary className="cs-button cs-button-outline-primary">
                {copy.heroBookNow}
                <MaterialIcon name="arrow_downward" className="icon-arrowDown" />
              </summary>
              <div className="cs-hero-book-picker-panel" role="group" aria-label={copy.heroChooseStudio}>
                <p>{copy.heroChooseStudio}</p>
                <ul>
                  {STUDIOS.map((studio) => (
                    <li key={studio.id}>
                      <a
                        href={studio.bookingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={studio.bookAtLabel[locale]}
                      >
                        <span>{studio.bookAtLabel[locale]}</span>
                        <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </details>

            <a className="cs-button cs-button-primary" href={GIFT_CARD_URL}>
              {copy.giftCardsButton}
              <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
            </a>
          </div>
        </div>
      </div>

      <div className="cs-hero-media">
        <img
          src={HERO_IMAGE_SRC}
          srcSet={HERO_IMAGE_SRCSET}
          sizes="(max-width: 700px) 100vw, (max-width: 980px) 42vw, 48vw"
          width={1536}
          height={1024}
          alt={copy.heroImageAlt}
          className="cs-hero-image"
          loading="eager"
          fetchPriority="high"
          decoding="async"
        />
      </div>
    </section>
  );
}
