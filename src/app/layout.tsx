import type { Metadata } from 'next';
import { DM_Serif_Display, Figtree } from 'next/font/google';
import type { ReactNode } from 'react';
import { CustomerQueryProvider } from '@/features/customer-session/components/CustomerQueryProvider';
import './globals.css';

/** The interface face, for all text and numbers. `latin-ext` carries the ₹ sign. */
const figtree = Figtree({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-figtree',
  display: 'swap',
});

/** The restaurant's name only. It has no ₹, no aligned digits and one weight. */
const dmSerif = DM_Serif_Display({
  subsets: ['latin', 'latin-ext'],
  weight: '400',
  variable: '--font-dm-serif',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'Steward', template: '%s · Steward' },
};

/**
 * The customer application (F-01): mobile-first, no restaurant-user session,
 * and a query client whose 401 handling never leads to a sign-in page.
 * Restaurant branding (F8-BCD-5) is not provided by the backend yet, so the
 * Steward base design applies as the safe default.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${figtree.variable} ${dmSerif.variable}`}>
      <body className="bg-background font-sans text-text antialiased">
        <CustomerQueryProvider>
          <main className="mx-auto min-h-dvh w-full max-w-xl px-5 py-6">{children}</main>
        </CustomerQueryProvider>
      </body>
    </html>
  );
}
