import type { MetadataRoute } from "next";

/**
 * The PWA manifest.
 *
 * `display: standalone` so the app opens without browser chrome from the home
 * screen, which is how all three flatmates will actually use it.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FlatSplit",
    short_name: "FlatSplit",
    description: "Rent, utilities and Paripati, split honestly.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7f8fa",
    theme_color: "#f7f8fa",
    lang: "en-IN",
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Log a meal", url: "/meals/new" },
      { name: "Balances", url: "/balances" },
    ],
  };
}
