'use client';

import React, { useEffect, useRef } from 'react';
import { LOCALE_COPY, Locale, PHONE_DISPLAY, STUDIOS } from '@/data/site-data';
import { CloseIcon, MaterialIcon } from './Icons';

interface LocationActionDialogProps {
  locale: Locale;
  isSubpage?: boolean;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export default function LocationActionDialog({
  locale,
  isSubpage = false,
  isOpen,
  onOpen,
  onClose,
}: LocationActionDialogProps) {
  const copy = LOCALE_COPY[locale];
  const dialogId = `cs-location-action-${locale}`;
  const titleId = `${dialogId}-title`;
  const descId = `${dialogId}-description`;
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  return (
    <>
      {!isSubpage && (
        <div className="cs-mobile-contact">
          <button
            className="cs-button cs-button-outline-primary"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            aria-controls={dialogId}
            onClick={onOpen}
          >
            <MaterialIcon name="call" className="icon-call" />
            <span>{copy.callUs}</span>
          </button>
          <button
            className="cs-button cs-button-primary"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            aria-controls={dialogId}
            onClick={onOpen}
          >
            <span>{copy.bookNow}</span>
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="cs-location-action-dialog"
        id={dialogId}
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={(e) => {
          e.preventDefault();
          onClose();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
      >
        <div className="cs-location-action-dialog-content">
          <header className="cs-location-action-dialog-header">
            <h2 id={titleId} tabIndex={-1}>
              {copy.modalTitle}
            </h2>
            <button
              className="cs-location-action-dialog-close"
              type="button"
              aria-label={copy.modalCloseAria}
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          </header>

          <p id={descId}>{copy.modalDescription}</p>

          <ul className="cs-location-action-list">
            {STUDIOS.map((studio) => {
              const studioName = studio.name[locale];
              const mapTitle =
                locale === 'ko' ? `${studioName} 위치 지도` : `Map for ${studioName}`;
              return (
                <li key={studio.id} className="cs-location-action-card">
                  <iframe
                    className="cs-location-action-map"
                    title={mapTitle}
                    src={studio.mapEmbedUrl}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                  <div className="cs-location-action-card-content">
                    <div className="cs-location-action-card-summary">
                      <h3 className="cs-location-action-name">{studioName}</h3>
                      <address className="cs-location-action-address">{studio.address}</address>
                      <div className="cs-location-action-details">
                        <p className="cs-location-action-detail">{studio.hours[locale]}</p>
                        <p className="cs-location-action-detail">{PHONE_DISPLAY}</p>
                      </div>
                    </div>

                    <div className="cs-location-action-card-actions">
                      <a
                        className="cs-location-action-directions"
                        href={studio.directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${copy.modalDirectionsPrefix} ${studioName}`}
                      >
                        <MaterialIcon name="directions" className="icon-directions" />
                        <span>{copy.directionsLabel}</span>
                      </a>
                      <a
                        className="cs-button cs-button-primary cs-location-action-cta"
                        href={studio.bookingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${copy.modalBookPrefix} ${studioName}`}
                      >
                        <span>{copy.bookNow}</span>
                      </a>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </dialog>
    </>
  );
}
