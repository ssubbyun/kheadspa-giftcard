import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  LOCALE_COPY,
  Locale,
  SITE_URL,
  StudioId,
  getLocationJsonLd,
  getLocationPageData,
} from '@/data/site-data';
import SiteInteractiveShell from '@/components/SiteInteractiveShell';
import LocationSubpageView from '@/components/LocationSubpageView';

export const dynamicParams = false;

const SLUGS: StudioId[] = ['manhattan', 'norwood', 'fort-lee'];

export function generateStaticParams(): { locale: Locale; slug: StudioId }[] {
  const out: { locale: Locale; slug: StudioId }[] = [];
  for (const locale of ['en', 'ko'] as Locale[]) {
    for (const slug of SLUGS) {
      out.push({ locale, slug });
    }
  }
  return out;
}

function isStudioId(val: string): val is StudioId {
  return val === 'manhattan' || val === 'norwood' || val === 'fort-lee';
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug: rawSlug } = await params;
  if ((rawLocale !== 'en' && rawLocale !== 'ko') || !isStudioId(rawSlug)) {
    return {};
  }
  const locale: Locale = rawLocale;
  const slug: StudioId = rawSlug;
  const pageData = getLocationPageData(locale, slug);
  const copy = LOCALE_COPY[locale];
  const ogImg = `${SITE_URL}/og/${locale}-${slug}.png`;

  return {
    title: pageData.title,
    description: pageData.description,
    alternates: {
      canonical: `/${locale}/locations/${slug}/`,
      languages: {
        en: `/en/locations/${slug}/`,
        ko: `/ko/locations/${slug}/`,
        'x-default': `/en/locations/${slug}/`,
      },
    },
    openGraph: {
      title: pageData.h1,
      description: pageData.description,
      siteName: 'K-headspa & wellness',
      locale: copy.ogLocale,
      type: 'website',
      url: `${SITE_URL}/${locale}/locations/${slug}/`,
      images: [
        {
          url: ogImg,
          width: 1200,
          height: 630,
          type: 'image/png',
          alt: pageData.h1,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: pageData.h1,
      description: pageData.description,
      images: [
        {
          url: ogImg,
          width: 1200,
          height: 630,
          type: 'image/png',
          alt: pageData.h1,
        },
      ],
    },
  };
}

export default async function LocationDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug: rawSlug } = await params;
  if ((rawLocale !== 'en' && rawLocale !== 'ko') || !isStudioId(rawSlug)) {
    notFound();
  }
  const locale: Locale = rawLocale;
  const slug: StudioId = rawSlug;
  const otherLocale: Locale = locale === 'en' ? 'ko' : 'en';
  const switchLocaleHref = `/${otherLocale}/locations/${slug}/`;
  const jsonLd = getLocationJsonLd(locale, slug);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteInteractiveShell
        locale={locale}
        isSubpage
        switchLocaleHref={switchLocaleHref}
      >
        <LocationSubpageView locale={locale} slug={slug} />
      </SiteInteractiveShell>
    </>
  );
}
