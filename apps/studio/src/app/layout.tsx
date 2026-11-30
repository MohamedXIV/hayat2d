import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Hayat2D Studio — Slice 01 Living Mesh',
  description:
    'Open-source, AI-native 2D rigging and animation Studio powered by pure Rust/WASM core and orthographic WebGL2 Babylon.js renderer.',
  openGraph: {
    title: 'Hayat2D Studio — Slice 01 Living Mesh',
    description:
      'Open-source, AI-native 2D rigging and animation Studio powered by pure Rust/WASM core and orthographic WebGL2 Babylon.js renderer.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased selection:bg-[var(--accent-lagoon)]/25">
        {children}
      </body>
    </html>
  );
}
