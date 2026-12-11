import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { APP_NAME, TAGLINE } from '@/lib/config';
import './globals.css';

const geist = Geist({ variable: '--font-geist', subsets: ['latin'], display: 'swap' });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'], display: 'swap' });

export const metadata: Metadata = {
  title: `${APP_NAME} — ${TAGLINE}`,
  description:
    'Leemo is a voice-first AI companion: talk out loud with an expressive 3D character that listens, thinks and answers in real time, in English, Hindi and Hinglish.',
  applicationName: APP_NAME,
  keywords: ['Leemo AI', 'voice AI', 'AI companion', 'Gemini Live', 'Groq', 'speech to speech'],
  openGraph: {
    title: `${APP_NAME} — ${TAGLINE}`,
    description: 'Talk with Leemo, your AI friend, in real time.',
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
  themeColor: '#0a0a0d',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`dark ${geist.variable} ${geistMono.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
