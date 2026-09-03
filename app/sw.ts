/// <reference lib="webworker" />

import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";

/**
 * The service worker.
 *
 * Serwist, not `next-pwa`: the latter is unmaintained and does not work with
 * the App Router.
 *
 * Scope is deliberately narrow. Offline *writes* are out of scope for v1, and
 * caching them would be worse than not having them -- a queued meal that
 * silently replays days later, against prices and a roster that have since
 * changed, is exactly the kind of surprise this ledger must not produce.
 *
 * So: the shell and static assets are cached so the app opens instantly and
 * survives a flaky connection, while anything that reads or writes the ledger
 * goes to the network every time. A stale balance shown as current would be
 * worse than a spinner.
 */

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    /*
     * Never serve money from a cache. Auth, the Supabase API, server actions
     * and every route handler bypass the cache entirely -- an amount is only
     * ever correct at the moment it was read.
     */
    {
      matcher: ({ url, request }) =>
        url.pathname.startsWith("/api/") ||
        url.pathname.startsWith("/auth/") ||
        url.hostname.endsWith(".supabase.co") ||
        request.headers.get("Next-Action") !== null,
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher: ({ request }) => request.destination === "document",
      },
    ],
  },
});

serwist.addEventListeners();
