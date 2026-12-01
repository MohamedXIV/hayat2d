import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Hayat2D Studio — 2D Rigging & AI-Native Animation',
  description:
    'Open-source, AI-native 2D rigging and animation Studio powered by pure Rust/WASM core, orthographic WebGL2 Babylon.js renderer, and local MCP.',
  openGraph: {
    title: 'Hayat2D Studio — 2D Rigging & AI-Native Animation',
    description:
      'Open-source, AI-native 2D rigging and animation Studio powered by pure Rust/WASM core, orthographic WebGL2 Babylon.js renderer, and local MCP.',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" data-theme="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="h-screen w-screen overflow-hidden antialiased selection:bg-[var(--accent-lagoon)]/25">
        {children}
      </body>
    </html>
  );
}
