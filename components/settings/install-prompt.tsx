"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * "Add to home screen".
 *
 * Two very different paths:
 *
 *   Android/Chrome fires `beforeinstallprompt`, which can be saved and
 *   replayed from a real user gesture. That gives a genuine one-tap install.
 *
 *   iOS Safari fires nothing and offers no API at all. The only route is
 *   Share -> Add to Home Screen, done by hand. So iOS gets written
 *   instructions rather than a button that would do nothing -- and it matters
 *   here, because the home-screen install is what makes this feel like an app
 *   rather than a website.
 */

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const NO_SUBSCRIBE = () => () => {};

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    // Safari's own non-standard flag, the only way to detect it on iOS.
    ("standalone" in window.navigator && window.navigator.standalone === true)
  );
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPadOS reports as a Mac; the touch points give it away.
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function InstallPrompt() {
  const [deferred, setDeferred] = useState<InstallPromptEvent | null>(null);

  const installed = useSyncExternalStore(NO_SUBSCRIBE, isStandalone, () => true);
  const ios = useSyncExternalStore(NO_SUBSCRIBE, isIOS, () => false);

  useEffect(() => {
    function onBeforeInstall(event: Event) {
      // Chrome shows its own mini-infobar unless this is prevented; we would
      // rather offer the install where the user is already looking.
      event.preventDefault();
      setDeferred(event as InstallPromptEvent);
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  // Already on the home screen: nothing useful to say.
  if (installed) return null;

  if (ios) {
    return (
      <div className="rounded-lg border bg-card p-4">
        <h3 className="text-sm font-medium">Add FlatSplit to your home screen</h3>
        <ol className="mt-2 space-y-1.5 text-sm text-muted-foreground">
          <li className="flex items-center gap-2">
            <Share className="size-4 shrink-0" aria-hidden="true" />
            Tap Share at the bottom of Safari
          </li>
          <li className="flex items-center gap-2">
            <SquarePlus className="size-4 shrink-0" aria-hidden="true" />
            Choose &ldquo;Add to Home Screen&rdquo;
          </li>
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">
          It then opens like an app, without the browser bar.
        </p>
      </div>
    );
  }

  if (!deferred) return null;

  return (
    <div className="rounded-lg border bg-card p-4">
      <h3 className="text-sm font-medium">Add FlatSplit to your home screen</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Opens like an app, and is quicker to reach at dinner time.
      </p>
      <Button
        className="tap mt-3 w-full"
        onClick={() => {
          void deferred.prompt().then(async () => {
            await deferred.userChoice;
            // The saved event can only be used once.
            setDeferred(null);
          });
        }}
      >
        Install
      </Button>
    </div>
  );
}
