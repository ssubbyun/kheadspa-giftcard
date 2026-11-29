import React from 'react';
import type { Metadata } from 'next';
import BookingClient from '@/components/booking/BookingClient';
import ExternalBookingRedirect from '@/components/booking/ExternalBookingRedirect';
import { isInternalBookingEnabled } from '@/lib/booking-config';

export const metadata: Metadata = {
  title: 'Book an Appointment | K-headspa & wellness',
  description:
    'Book your Korean head spa, facial, or body wellness treatment directly by studio and room at Manhattan, Fort Lee, or Norwood.',
  alternates: {
    canonical: '/book',
  },
  openGraph: {
    title: 'Book an Appointment | K-headspa & wellness',
    description:
      'Book your Korean head spa, facial, or body wellness treatment directly by studio and room at Manhattan, Fort Lee, or Norwood.',
    type: 'website',
    url: '/book',
  },
};

export default function BookPage() {
  return isInternalBookingEnabled() ? <BookingClient /> : <ExternalBookingRedirect />;
}
