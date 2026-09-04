import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

/*
 * Note on bundlers: `next dev` uses Turbopack, but `next build` is pinned to
 * webpack (see the build script). @serwist/next is a webpack plugin, and under
 * Turbopack its hook never runs -- the build succeeds and silently emits no
 * public/sw.js, so the PWA simply does not exist. Revisit when Serwist ships
 * Turbopack support.
 */
const withSerwist = withSerwistInit({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  // A service worker in development caches half-built assets and then serves
  // them after a change, which reads as "my edit did nothing".
  disable: process.env.NODE_ENV === "development",
  reloadOnOnline: true,
});

const nextConfig: NextConfig = {
  /*
   * Pin the workspace root. Without it Turbopack walks up and finds an
   * unrelated package-lock.json in the parent directory, then warns that it is
   * ignoring it -- and would resolve dependencies from the wrong place if that
   * file ever mattered.
   */
  turbopack: {
    root: import.meta.dirname,
  },

  /*
   * The dev overlay's floating badge sits bottom-left, exactly on top of the
   * first item in the bottom nav. On a phone that makes "Today" untappable and
   * makes the nav impossible to review honestly.
   */
  devIndicators: false,
};

export default withSerwist(nextConfig);
