import type { Metadata, Viewport } from 'next';
import { Outfit, Plus_Jakarta_Sans } from 'next/font/google';
import { APP_NAME, TAGLINE } from '@/lib/config';
import './globals.css';

const jakarta = Plus_Jakarta_Sans({ variable: '--font-jakarta', subsets: ['latin'], display: 'swap' });
const outfit = Outfit({ variable: '--font-outfit', subsets: ['latin'], weight: ['600', '700', '800'], display: 'swap' });

export const metadata: Metadata = {
  title: `${APP_NAME} — ${TAGLINE}`,
  description:
    'Leemo is a voice-first AI companion: talk out loud with an expressive 3D cat that listens, thinks and answers in real time, in English, Hindi and Hinglish.',
  applicationName: APP_NAME,
  keywords: ['Leemo AI', 'voice AI', 'AI companion', 'talking cat', 'Gemini Live', 'Groq'],
  openGraph: {
    title: `${APP_NAME} — ${TAGLINE}`,
    description: 'Talk with Leemo, your expressive AI friend, in real time.',
    siteName: APP_NAME,
    type: 'website',
  },
  twitter: { card: 'summary', title: APP_NAME, description: TAGLINE },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0a0724',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${jakarta.variable} ${outfit.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
