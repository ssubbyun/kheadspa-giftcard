import React from 'react';
import type { Metadata } from 'next';
import { SITE_URL } from '@/data/site-data';
import '@/styles/site.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: 'K-headspa & wellness',
  icons: {
    icon: [{ url: '/icon.png', type: 'image/png', sizes: '512x512' }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
    },
  },
};

const INIT_HTML_SCRIPT = `(function(){try{var p=location.pathname||'';if(p.indexOf('/ko')===0){document.documentElement.lang='ko';}var m=localStorage.getItem('k-headspa-color-mode');if(m==='light'||m==='dark'){document.documentElement.dataset.theme=m;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link
          rel="preload"
          href="/fonts/material-symbols-outlined-subset.woff2"
          as="font"
          crossOrigin="anonymous"
          type="font/woff2"
        />
        <script dangerouslySetInnerHTML={{ __html: INIT_HTML_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
