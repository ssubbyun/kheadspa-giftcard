'use client';

import { useEffect } from 'react';

export default function RootRedirectPage() {
  useEffect(() => {
    window.location.replace('/en/');
  }, []);

  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <p>
        Redirecting to <a href="/en/">/en/</a>…
      </p>
    </main>
  );
}
