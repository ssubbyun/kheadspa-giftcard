import React from 'react';
import { notFound } from 'next/navigation';
import { Locale } from '@/data/site-data';

export const dynamicParams = false;

export function generateStaticParams(): { locale: Locale }[] {
  return [{ locale: 'en' }, { locale: 'ko' }];
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  if (rawLocale !== 'en' && rawLocale !== 'ko') {
    notFound();
  }
  return <>{children}</>;
}
