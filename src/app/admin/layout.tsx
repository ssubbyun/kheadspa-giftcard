import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Admin Console | K-headspa & wellness',
  description:
    'Internal studio operations, RBAC staff console, POS, and booking management for K-headspa & wellness.',
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-screen bg-[#fff8f5] text-[#201b16]">
      {children}
    </div>
  );
}
