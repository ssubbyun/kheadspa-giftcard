'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  LOCALE_COPY,
  Locale,
  ServiceItem,
  STUDIOS,
  StudioId,
  getCategoryImageSrcSet,
  getMenus,
} from '@/data/site-data';
import { MaterialIcon } from './Icons';
import { useBookingModal } from './SiteInteractiveShell';

function ServiceRow({
  item,
  locale,
  onOpenBookingModal,
}: {
  item: ServiceItem;
  locale: Locale;
  onOpenBookingModal: () => void;
}) {
  const copy = LOCALE_COPY[locale];
  const modalId = `cs-location-action-${locale}`;

  const handleActionClick = () => {
    onOpenBookingModal();
  };

  return (
    <li className="cs-service-row" id={item.id}>
      <div className="cs-service-option">
        <span className="cs-service-name-wrap">
          <span className="cs-service-name" role="heading" aria-level={4}>
            {item.name}
            {item.nameOriginal && (
              <span className="cs-service-name-original" lang="en">
                {item.nameOriginal}
              </span>
            )}
          </span>
          <span className="cs-service-duration">{item.duration}</span>
        </span>

        <span className="cs-service-price-wrap" role="group" aria-label={item.priceKicker}>
          <span className="cs-service-price-cell">
            <span className="cs-service-price-kicker">{item.priceKicker}</span>
            {item.priceIsInquiry ? (
              <strong className="cs-price-inquiry">{item.priceValue}</strong>
            ) : (
              <strong>{item.priceValue}</strong>
            )}
          </span>
          {item.priceQualifier && (
            <span className="cs-price-qualifier">{item.priceQualifier}</span>
          )}
        </span>
      </div>

      <p className="cs-service-description">{item.description}</p>

      <div className="cs-included-preview">
        <p className="cs-included-label">{copy.whatIncludedLabel}</p>
        <ul className="cs-included-list">
          {item.included.map((inc) => (
            <li key={inc}>{inc}</li>
          ))}
        </ul>
      </div>

      <details className="cs-program-details">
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
            <h4>{copy.bestForHeading}</h4>
            <p>{item.bestFor}</p>
          </section>
          <section className="cs-program-detail-block">
            <h4>{copy.whatToExpectHeading}</h4>
            <ol className="cs-treatment-flow">
              {item.flow.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        </div>
      </details>

      <div className="cs-service-booking-action">
        {item.actionType === 'link' && item.actionHref ? (
          <a
            className="cs-button cs-button-primary cs-service-book-button"
            href={item.actionHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>{item.actionLabel}</span>
          </a>
        ) : (
          <button
            className="cs-button cs-button-primary cs-service-book-button"
            type="button"
            aria-haspopup="dialog"
            aria-controls={modalId}
            onClick={handleActionClick}
          >
            <span>{item.actionLabel}</span>
          </button>
        )}
      </div>
    </li>
  );
}

export default function ServicesSection({
  locale,
}: {
  locale: Locale;
}) {
  const [selectedStudio, setSelectedStudio] = useState<StudioId>('manhattan');
  const [isStuck, setIsStuck] = useState(false);
  const switcherRef = useRef<HTMLFieldSetElement>(null);
  const onOpenBookingModal = useBookingModal();
  const copy = LOCALE_COPY[locale];
  const menus = getMenus(locale);

  useEffect(() => {
    const checkStuck = () => {
      const el = switcherRef.current;
      if (!el) return;
      const computedTop = Number.parseFloat(window.getComputedStyle(el).top) || 0;
      const rect = el.getBoundingClientRect();
      const stuckNow = rect.top <= computedTop + 2;
      setIsStuck((prev) => (prev === stuckNow ? prev : stuckNow));
    };

    checkStuck();
    window.addEventListener('scroll', checkStuck, { passive: true });
    window.addEventListener('resize', checkStuck);
    return () => {
      window.removeEventListener('scroll', checkStuck);
      window.removeEventListener('resize', checkStuck);
    };
  }, []);

  const handleCollapseGroup = (e: React.MouseEvent<HTMLButtonElement>) => {
    const detailsEl = e.currentTarget.closest('details');
    if (detailsEl) {
      detailsEl.open = false;
      const summaryEl = detailsEl.querySelector('summary');
      if (summaryEl) {
        summaryEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  };

  return (
    <section className="cs-services" id="services" aria-labelledby="cs-services-title">
      <div className="cs-section-shell">
        <div className="cs-section-heading">
          <h2 id="cs-services-title">{copy.servicesTitle}</h2>
          <p>{copy.servicesIntro}</p>
        </div>

        <fieldset
          ref={switcherRef}
          className="cs-price-region-switcher"
          data-stuck={isStuck ? 'true' : undefined}
        >
          <legend className="visually-hidden">{copy.chooseStudioLabel}</legend>
          <span className="cs-price-region-label" aria-hidden="true">
            {copy.chooseStudioLabel}
          </span>
          <div className="cs-price-region-options">
            {STUDIOS.map((studio) => {
              const inputId = `cs-location-menu-${studio.id}`;
              return (
                <label key={studio.id} className="cs-price-region-option" htmlFor={inputId}>
                  <input
                    className="cs-price-region-input"
                    id={inputId}
                    type="radio"
                    name="customer-booking-location"
                    checked={selectedStudio === studio.id}
                    value={studio.id}
                    onChange={() => setSelectedStudio(studio.id)}
                  />
                  <span className="cs-price-region-option-body">
                    <span>{studio.name[locale]}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="cs-location-menus">
          {STUDIOS.map((studio) => {
            const studioMenu = menus[studio.id];
            return (
              <div
                key={studio.id}
                className="cs-location-menu"
                data-location={studio.id}
              >
                {studio.id === 'fort-lee' && (
                  <p className="cs-studio-availability-note">{copy.fortLeeMenuNote}</p>
                )}
                {studio.id === 'norwood' && (
                  <p className="cs-studio-availability-note">{copy.norwoodMenuNote}</p>
                )}

                <div className="cs-service-groups">
                  {studioMenu.groups.map((group) => (
                    <details
                      key={group.title}
                      className="cs-service-group"
                      open={group.open || undefined}
                    >
                      <summary className="cs-group-summary">
                        <span className="cs-group-photo">
                          <img
                            src={group.imgSrc}
                            srcSet={getCategoryImageSrcSet(group.imgSrc)}
                            sizes="(max-width: 380px) calc(100vw - 40px), (max-width: 700px) calc(100vw - 48px), (max-width: 980px) calc(100vw - 64px), 44vw"
                            width={1536}
                            height={1024}
                            alt=""
                            className="cs-group-image"
                            loading="lazy"
                            fetchPriority="low"
                            decoding="async"
                          />
                        </span>
                        <span className="cs-group-copy">
                          <span className="cs-group-title" role="heading" aria-level={3}>
                            {group.title}
                          </span>
                          <span className="cs-group-price-summary">{group.summary}</span>
                          <span className="cs-group-description">{group.desc}</span>
                        </span>
                        <span className="cs-disclosure-toggle" aria-hidden="true">
                          <MaterialIcon name="add" className="icon-add" />
                          <MaterialIcon name="remove" className="icon-remove" />
                        </span>
                      </summary>

                      <div className="cs-group-content">
                        <ul className="cs-service-list">
                          {group.services.map((service) => (
                            <ServiceRow
                              key={service.id}
                              item={service}
                              locale={locale}
                              onOpenBookingModal={onOpenBookingModal}
                            />
                          ))}
                        </ul>
                        <div className="cs-group-collapse-wrap">
                          <button
                            className="cs-group-collapse-button"
                            type="button"
                            onClick={handleCollapseGroup}
                          >
                            <span>{copy.collapseCategoryLabel}</span>
                            <MaterialIcon name="arrow_upward" className="icon-arrowUp" />
                          </button>
                        </div>
                      </div>
                    </details>
                  ))}
                </div>

                <details className="cs-add-ons">
                  <summary className="cs-add-ons-summary">
                    <span className="cs-add-ons-heading">
                      <span className="cs-add-ons-title" role="heading" aria-level={3}>
                        {studioMenu.addonsSection.title}
                      </span>
                      <span className="cs-add-ons-summary-copy">
                        {studioMenu.addonsSection.summaryCopy}
                      </span>
                    </span>
                    <span className="cs-disclosure-toggle" aria-hidden="true">
                      <MaterialIcon name="add" className="icon-add" />
                      <MaterialIcon name="remove" className="icon-remove" />
                    </span>
                  </summary>

                  <div className="cs-add-ons-content">
                    <p>{studioMenu.addonsSection.intro}</p>
                    <ul className="cs-add-on-list">
                      {studioMenu.addonsSection.items.map((addon) => (
                        <ServiceRow
                          key={addon.id}
                          item={addon}
                          locale={locale}
                          onOpenBookingModal={onOpenBookingModal}
                        />
                      ))}
                    </ul>
                  </div>
                </details>
              </div>
            );
          })}
        </div>

        {selectedStudio !== 'norwood' && (
          <p className="cs-location-catalog-note cs-services-duration-note">
            {copy.servicesDurationNote}
          </p>
        )}
      </div>
    </section>
  );
}
