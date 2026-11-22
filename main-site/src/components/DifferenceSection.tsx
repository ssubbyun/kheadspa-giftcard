import React from 'react';
import { LOCALE_COPY, Locale } from '@/data/site-data';

export default function DifferenceSection({ locale }: { locale: Locale }) {
  const copy = LOCALE_COPY[locale];

  return (
    <section className="cs-difference" aria-labelledby="cs-difference-title">
      <div className="cs-difference-inner cs-section-shell">
        <div className="cs-difference-intro">
          <h2 id="cs-difference-title">{copy.differenceTitle}</h2>
          <p>{copy.differenceIntro}</p>
        </div>
        <ul className="cs-difference-points">
          {copy.differencePoints.map((pt) => (
            <li key={pt.title}>
              <h3>{pt.title}</h3>
              <p>{pt.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
