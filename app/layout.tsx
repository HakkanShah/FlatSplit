import type { Metadata, Viewport } from "next";
import { Figtree, IBM_Plex_Mono, IBM_Plex_Sans_Devanagari } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { PALETTE_BOOT_SCRIPT } from "@/components/shell/palette-switcher";
import { isDemoMode } from "@/lib/demo/mode";
import "./globals.css";

/**
 * Two roles, two faces.
 *
 * Figtree carries the interface: geometric-humanist with softened terminals,
 * which sits naturally against the rounded, bevelled surfaces without tipping
 * into anything childish -- this is still a record of money.
 *
 * IBM Plex Mono carries every rupee amount, so columns of figures align
 * digit-for-digit however tactile the surface behind them gets.
 *
 * Plex Sans Devanagari is a fallback, not a third voice: Hinglish input is
 * mostly Latin script, but a raw utterance may contain Devanagari and is
 * echoed back verbatim on the confirm sheet.
 */
const ui = Figtree({
  variable: "--font-ui",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const plexDevanagari = IBM_Plex_Sans_Devanagari({
  variable: "--font-plex-deva",
  subsets: ["devanagari"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "FlatSplit",
  description: "Rent, utilities and Paripati, split honestly.",
  applicationName: "FlatSplit",
  appleWebApp: {
    capable: true,
    title: "FlatSplit",
    statusBarStyle: "default",
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The input bar sits above the gesture bar; let the page own the full height.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#14161f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${ui.variable} ${plexMono.variable} ${plexDevanagari.variable} h-full antialiased`}
    >
      <head>
        {/*
          Applies the chosen demo palette before first paint. Without it every
          navigation flashes the default colour before hydration corrects it.
          Demo-only, and a no-op when nothing is stored.
        */}
        {isDemoMode() ? (
          <script dangerouslySetInnerHTML={{ __html: PALETTE_BOOT_SCRIPT }} />
        ) : null}
      </head>
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
