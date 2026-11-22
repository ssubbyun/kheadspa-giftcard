import React from 'react';
import {
  EMAIL_INQUIRY_HREF,
  LOCALE_COPY,
  Locale,
  PHONE_DISPLAY,
  PHONE_HREF,
  STUDIOS,
} from '@/data/site-data';
import { MaterialIcon } from './Icons';

export default function LocationsSection({ locale }: { locale: Locale }) {
  const copy = LOCALE_COPY[locale];

  return (
    <section className="cs-locations" id="locations" aria-labelledby="contact">
      <div className="cs-section-shell">
        <div className="cs-section-heading">
          <h2 id="contact">{copy.locationsTitle}</h2>
          <p>
            {copy.locationsIntro}{' '}
            <a className="cs-text-action" href={EMAIL_INQUIRY_HREF[locale]}>
              <MaterialIcon name="mail" className="icon-mail" />
              {copy.emailTeamLabel}
            </a>
          </p>
        </div>

        <ul className="cs-location-grid">
          {STUDIOS.map((studio) => (
            <li key={studio.id} className="cs-location-card" id={studio.id}>
              <div className="cs-location-heading">
                <h3>
                  <a href={`/${locale}/locations/${studio.id}/`}>{studio.name[locale]}</a>
                </h3>
              </div>
              <address className="cs-location-address">{studio.address}</address>
              <p className="cs-location-hours">{studio.hours[locale]}</p>
              <div className="cs-location-contact-group">
                <a className="cs-location-phone" href={PHONE_HREF} aria-label={PHONE_DISPLAY}>
                  <MaterialIcon name="call" className="icon-call" />
                  {PHONE_DISPLAY}
                </a>
                <div className="cs-location-actions">
                  <a
                    className="cs-location-link"
                    href={studio.directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MaterialIcon name="directions" className="icon-directions" />
                    {copy.directionsLabel}
                  </a>
                </div>
              </div>
              <a
                className="cs-button cs-button-primary cs-location-book-button"
                href={studio.bookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={studio.bookAtLabel[locale]}
              >
                <span>{copy.bookNow}</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
