import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  LOCALE_COPY,
  Locale,
  SITE_URL,
  getHomepageJsonLd,
} from '@/data/site-data';
import SiteInteractiveShell from '@/components/SiteInteractiveShell';
import HeroSection from '@/components/HeroSection';
import DifferenceSection from '@/components/DifferenceSection';
import ServicesSection from '@/components/ServicesSection';
import LocationsSection from '@/components/LocationsSection';
import PoliciesSection from '@/components/PoliciesSection';

const OG_IMAGE_ALT =
  'K-HEADSPA & WELLNESS: A little time to reset, from scalp to body. / 두피부터 바디까지, 나를 위한 편안한 시간.';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  if (rawLocale !== 'en' && rawLocale !== 'ko') return {};
  const locale: Locale = rawLocale;
  const copy = LOCALE_COPY[locale];
  const ogImg = `${SITE_URL}/og/${locale}.png`;

  return {
    title: copy.homepageTitle,
    description: copy.homepageDescription,
    alternates: {
      canonical: `/${locale}/`,
      languages: {
        en: '/en/',
        ko: '/ko/',
        'x-default': '/en/',
      },
    },
    openGraph: {
      title: copy.ogTitle,
      description: copy.homepageDescription,
      siteName: 'K-headspa & wellness',
      locale: copy.ogLocale,
      type: 'website',
      url: `${SITE_URL}/${locale}/`,
      images: [
        {
          url: ogImg,
          width: 1200,
          height: 630,
          type: 'image/png',
          alt: OG_IMAGE_ALT,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: copy.ogTitle,
      description: copy.homepageDescription,
      images: [
        {
          url: ogImg,
          width: 1200,
          height: 630,
          type: 'image/png',
          alt: OG_IMAGE_ALT,
        },
      ],
    },
  };
}

export default async function LocaleHomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  if (rawLocale !== 'en' && rawLocale !== 'ko') {
    notFound();
  }
  const locale: Locale = rawLocale;
  const switchLocaleHref = locale === 'en' ? '/ko/' : '/en/';
  const jsonLd = getHomepageJsonLd(locale);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SiteInteractiveShell locale={locale} switchLocaleHref={switchLocaleHref}>
        <main lang={locale}>
          <HeroSection locale={locale} />
          <DifferenceSection locale={locale} />
          <ServicesSection locale={locale} />
          <LocationsSection locale={locale} />
          <PoliciesSection locale={locale} />
        </main>
      </SiteInteractiveShell>
    </>
  );
}
