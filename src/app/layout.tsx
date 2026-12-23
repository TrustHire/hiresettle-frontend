import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import '@/styles/globals.css';
import { LOCALE_COOKIE, resolveLocale } from '@/lib/i18n/config';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'HireSettle', template: '%s | HireSettle' },
  description: 'Milestone-based recruiter fee escrow on Stellar Soroban',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    // iOS ignores manifest icons and needs an opaque PNG for the home screen.
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  manifest: '/manifest.json',
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = resolveLocale(cookies().get(LOCALE_COOKIE)?.value);
  // Per-request CSP nonce set by src/middleware.ts
  const nonce = headers().get('x-nonce') ?? undefined;

  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `try{var theme=localStorage.getItem('hiresettle_theme');if(theme==='dark'||theme==='high-contrast')document.documentElement.dataset.theme=theme;}catch{}`,
          }}
        />
      </head>
      <body>
        <Providers locale={locale}>{children}</Providers>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js'));}`,
          }}
        />
      </body>
    </html>
  );
}
