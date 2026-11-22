import React from 'react';
import { LOCALE_COPY, Locale } from '@/data/site-data';
import { MaterialIcon } from './Icons';

export default function PoliciesSection({ locale }: { locale: Locale }) {
  const copy = LOCALE_COPY[locale];

  return (
    <section className="cs-policies" id="policies" aria-labelledby="cs-policies-title">
      <div className="cs-section-shell">
        <div className="cs-section-heading">
          <h2 id="cs-policies-title">{copy.policiesTitle}</h2>
          <details className="cs-policy-disclosure">
            <summary>
              <span>{copy.readPoliciesLabel}</span>
              <span className="cs-disclosure-toggle" aria-hidden="true">
                <MaterialIcon name="add" className="icon-add" />
                <MaterialIcon name="remove" className="icon-remove" />
              </span>
            </summary>
            <div className="cs-policy-grid">
              {copy.policies.map((policy) => (
                <article key={policy.title} className="cs-policy-card" id={policy.id}>
                  <h3>{policy.title}</h3>
                  {policy.paragraphs.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                </article>
              ))}
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}
