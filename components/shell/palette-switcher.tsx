"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

/**
 * Demo-only palette picker.
 *
 * Exists so the identity colour can be chosen by looking at it on a real phone
 * rather than by reading hex values. It writes `data-palette` on `<html>`,
 * which is the only thing the palettes in `app/palettes.css` key off -- so
 * nothing about the app knows this control exists, and removing it removes the
 * whole feature.
 *
 * Not rendered outside demo mode.
 */

export const PALETTES = [
  { id: "plum", label: "Plum", swatch: "oklch(0.545 0.195 318)" },
  { id: "peacock", label: "Peacock", swatch: "oklch(0.560 0.118 208)" },
  { id: "wine", label: "Wine", swatch: "oklch(0.430 0.132 18)" },
  { id: "graphite", label: "Ink", swatch: "oklch(0.325 0.022 265)" },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];

const STORAGE_KEY = "flatsplit:palette";

/**
 * Applied before first paint by an inline script in the root layout, so the
 * chosen palette does not flash the default one on every navigation.
 * Kept here as the single definition of that logic.
 */
export const PALETTE_BOOT_SCRIPT = `
try {
  var p = localStorage.getItem(${JSON.stringify(STORAGE_KEY)});
  if (p && p !== "plum") document.documentElement.setAttribute("data-palette", p);
} catch (e) {}
`;

/**
 * The DOM attribute is the source of truth, not React state.
 *
 * The boot script has already applied it before first paint, so reading it as
 * an external store means there is nothing to synchronise in an effect -- and
 * no moment where the swatches disagree with the colours on screen.
 */
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function getSnapshot(): PaletteId {
  const attr = document.documentElement.getAttribute("data-palette");
  return PALETTES.some((p) => p.id === attr) ? (attr as PaletteId) : "plum";
}

export function PaletteSwitcher() {
  const active = useSyncExternalStore(subscribe, getSnapshot, () => "plum" as PaletteId);

  function choose(id: PaletteId) {
    // Plum is the default and carries no attribute, so production needs none.
    if (id === "plum") document.documentElement.removeAttribute("data-palette");
    else document.documentElement.setAttribute("data-palette", id);

    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Not being able to remember the choice is not worth failing over.
    }

    for (const notify of listeners) notify();
  }

  return (
    <div className="flex items-center gap-1.5">
      <span className="sr-only" id="palette-label">
        Colour theme
      </span>
      <div role="radiogroup" aria-labelledby="palette-label" className="flex gap-1.5">
        {PALETTES.map((p) => {
          const selected = p.id === active;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={p.label}
              title={p.label}
              onClick={() => choose(p.id)}
              className={cn(
                "size-6 rounded-full border transition-transform",
                // The selected swatch is ringed rather than merely bigger, so
                // the choice is not conveyed by size alone.
                selected
                  ? "scale-110 border-foreground/60 ring-2 ring-foreground/35 ring-offset-1 ring-offset-warn-soft"
                  : "border-black/15 hover:scale-105",
              )}
              style={{
                backgroundImage: `linear-gradient(180deg, color-mix(in oklab, ${p.swatch} 78%, white), ${p.swatch})`,
                boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.45), 0 1px 2px rgb(0 0 0 / 0.18)",
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
