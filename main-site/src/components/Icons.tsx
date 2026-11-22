import React from 'react';

export function MaterialIcon({
  name,
  className,
}: {
  name: string;
  className: string;
}) {
  return (
    <span className={`material-icon ${className}`} aria-hidden="true">
      {name}
    </span>
  );
}

export function CloseIcon() {
  return (
    <span className="material-icon icon-close" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
      </svg>
    </span>
  );
}

export function InstagramIcon() {
  return (
    <svg
      className="cs-instagram-icon cs-social-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function TikTokIcon() {
  return (
    <svg
      className="cs-social-icon"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 1 1-1.85-2.48V9.77a5.65 5.65 0 0 0-.74-.05A5.74 5.74 0 1 0 15.6 15.46V9.13a7.35 7.35 0 0 0 4.3 1.38V7.42a4.31 4.31 0 0 1-3.3-1.6Z" />
    </svg>
  );
}

export function YouTubeIcon() {
  return (
    <svg
      className="cs-social-icon"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.78 12 4.78 12 4.78s-5.93 0-7.64.46A2.75 2.75 0 0 0 2.42 7.2 28.8 28.8 0 0 0 2 12a28.8 28.8 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.71.46 7.64.46 7.64.46s5.93 0 7.64-.46a2.75 2.75 0 0 0 1.94-1.95A28.8 28.8 0 0 0 22 12a28.8 28.8 0 0 0-.42-4.81ZM10 15.05V8.95L15.27 12 10 15.05Z" />
    </svg>
  );
}

export function BrandWordmark({
  href,
  ariaLabel,
  className = 'cs-wordmark',
}: {
  href: string;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <a className={className} aria-label={ariaLabel} href={href}>
      <span className="cs-wordmark-symbol" aria-hidden="true" />
      <span className="cs-wordmark-type" aria-hidden="true">
        K-HEADSPA &amp; WELLNESS
      </span>
    </a>
  );
}
