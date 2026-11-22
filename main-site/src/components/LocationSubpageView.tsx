import React from 'react';
import {
  EMAIL_DISPLAY,
  EMAIL_INQUIRY_HREF,
  LOCALE_COPY,
  Locale,
  PHONE_DISPLAY,
  PHONE_HREF,
  STUDIOS,
  StudioId,
  getLocationPageData,
} from '@/data/site-data';
import { MaterialIcon } from './Icons';

export default function LocationSubpageView({
  locale,
  slug,
}: {
  locale: Locale;
  slug: StudioId;
}) {
  const copy = LOCALE_COPY[locale];
  const data = getLocationPageData(locale, slug);
  const studio = STUDIOS.find((s) => s.id === slug)!;

  return (
    <main lang={locale}>
      <section className="cs-location-landing-hero">
        <div className="cs-section-shell">
          <nav className="cs-location-breadcrumbs" aria-label={copy.mainNavAria}>
            <ol>
              <li>
                <a href={`/${locale}/`}>{copy.breadcrumbHome}</a>
              </li>
              <li>
                <a href={`/${locale}/#locations`}>{copy.footerLocationsAria}</a>
              </li>
              <li aria-current="page">{studio.name[locale]}</li>
            </ol>
          </nav>

          <p className="cs-location-landing-eyebrow">{data.eyebrow}</p>
          <h1>{data.h1}</h1>
          <p className="cs-location-landing-introduction">{data.intro}</p>

          <dl className="cs-location-landing-facts">
            <div>
              <dt>{data.facts[0]?.label || (locale === 'ko' ? '주소' : 'Address')}</dt>
              <dd>
                <address>{studio.address}</address>
              </dd>
            </div>
            <div>
              <dt>{data.facts[1]?.label || (locale === 'ko' ? '운영시간' : 'Hours')}</dt>
              <dd>{studio.hours[locale]}</dd>
            </div>
            <div>
              <dt>{data.facts[2]?.label || (locale === 'ko' ? '전화' : 'Phone')}</dt>
              <dd>
                <a href={PHONE_HREF}>{PHONE_DISPLAY}</a>
              </dd>
            </div>
            <div>
              <dt>{data.facts[3]?.label || (locale === 'ko' ? '이메일' : 'Email')}</dt>
              <dd>
                <a href={EMAIL_INQUIRY_HREF[locale]}>{EMAIL_DISPLAY}</a>
              </dd>
            </div>
          </dl>

          <div className="cs-hero-actions cs-location-landing-actions">
            <a
              className="cs-button cs-button-primary"
              href={studio.bookingUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {data.bookLabel}
              <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
            </a>
            <a
              className="cs-button cs-button-outline-primary"
              href={studio.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {data.dirLabel}
              <MaterialIcon name="directions" className="icon-directions" />
            </a>
          </div>
        </div>
      </section>

      <section className="cs-location-landing-services" aria-labelledby="cs-location-catalog-title">
        <div className="cs-section-shell">
          <div className="cs-section-heading">
            <h2 id="cs-location-catalog-title">{data.catalogHeading}</h2>
            <p>{data.catalogIntro}</p>
          </div>

          <div className="cs-location-catalog-groups">
            {data.catalogGroups.map((group) => (
              <section key={group.title} className="cs-location-catalog-group">
                <h3>{group.title}</h3>
                <p>{group.description}</p>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.name}>
                      <div className="cs-location-catalog-service-copy">
                        <h4>{item.name}</h4>
                        <span>{item.duration}</span>
                      </div>
                      <div className="cs-location-catalog-price">
                        <span>{item.priceKicker}</span>
                        <strong>{item.priceValue}</strong>
                        {item.priceQualifier && <small>{item.priceQualifier}</small>}
                      </div>
                      <p className="cs-location-catalog-service-description">{item.description}</p>
                      <details className="cs-program-details cs-location-catalog-program-details">
                        <summary
                          className="cs-program-details-summary"
                          aria-label={`${copy.treatmentDetailsPrefix} ${item.name}`}
                        >
                          <span>{copy.treatmentDetailsLabel}</span>
                          <span className="cs-disclosure-toggle" aria-hidden="true">
                            <MaterialIcon name="add" className="icon-add" />
                            <MaterialIcon name="remove" className="icon-remove" />
                          </span>
                        </summary>
                        <div className="cs-program-details-content">
                          <section className="cs-program-detail-block">
                            <h5>{copy.bestForHeading}</h5>
                            <p>{item.bestFor}</p>
                          </section>
                          <section className="cs-program-detail-block">
                            <h5>{copy.whatIncludedLabel}</h5>
                            <ul className="cs-included-list">
                              {item.included.map((inc) => (
                                <li key={inc}>{inc}</li>
                              ))}
                            </ul>
                          </section>
                          <section className="cs-program-detail-block">
                            <h5>{copy.whatToExpectHeading}</h5>
                            <ol className="cs-treatment-flow">
                              {item.flow.map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                          </section>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          <p className="cs-location-catalog-note">{data.catalogNote}</p>

          <div className="cs-location-full-menu">
            <div>
              <h2>{data.fullMenuH2}</h2>
              <p>{data.fullMenuP}</p>
            </div>
            <a className="cs-button cs-button-outline-primary" href={`/${locale}/#services`}>
              {data.fullMenuCta}
              <MaterialIcon name="arrow_forward" className="icon-arrowForward" />
            </a>
          </div>
        </div>
      </section>

      <section className="cs-location-other-branches" aria-labelledby="cs-location-other-title">
        <div className="cs-section-shell">
          <h2 id="cs-location-other-title">{data.otherTitle}</h2>
          <ul>
            {data.otherLinks.map((link) => (
              <li key={link.href}>
                <a href={link.href}>
                  <strong>{link.name}</strong>
                  <span>{link.address}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}
