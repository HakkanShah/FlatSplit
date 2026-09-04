# FlatSplit — design direction

A ledger three friends share, on a bright desk. It replaces a notebook on a
shelf. It should feel **quick, tactile and trustworthy**: fast to write to,
obvious to read back, and never clever about money.

The direction is **bright skeuomorphic** — real objects with real depth, in a
saturated daylight palette. Tokens live in
[`app/globals.css`](../app/globals.css); this file explains what they are for so
components stay consistent.

> Superseded the earlier flat "hairlines, one loud element" direction. If you
> find a component still using bare `border` + `bg-card`, it predates this and
> should move to one of the materials below.

## Materials

Skeuomorphism fails when every element becomes the same rounded card with the
same soft shadow. So the materials are **differentiated** — a receipt from
Paripati is a physically different object from a bill row or a button.

| Class | What it is | Used for |
| --- | --- | --- |
| `.paper` | A sheet lying on the desk | The default container: lists, panels, rows |
| `.receipt` | A slip with a torn foot | A **vendor order** only — so Paripati's order reads differently from everything else |
| `.well` | Recessed into the surface | Inputs, textareas, empty states — somewhere to *put* something |
| `.enamel` | Bright pressable object | The primary action, and the active nav tile. One per screen |
| `.key` | The neutral pressable | Secondary buttons |
| `.pip` / `.pip-mine` | Small raised token | Per-person chips on a meal |
| `.tray` | Solid raised bar | The floating nav and input bar |
| `.panel-warn` / `-debit` / `-credit` | Tinted status panel | Warnings, errors, callouts |

### How depth is built

Four stacked effects, never a single drop shadow:

1. a top inner highlight — light hitting the top bevel
2. a bottom inner shade — the underside of the bevel
3. a tight contact shadow — where the object meets the surface
4. a soft ambient shadow — the room

Pressing removes 1 and 3 and adds an inset, so `.enamel` and `.key` genuinely
look pushed in. Under `prefers-reduced-motion` the *lighting* still changes but
the element no longer travels.

### Deliberately not frosted glass

`.tray` is solid. Translucent bars are a flat-design idiom, and `backdrop-filter`
fails open to unreadable wherever it is unsupported or disabled — a bar you can
read the ledger straight through is worse than one you cannot see behind.

## Palette

Bright, saturated, daylight-legible.

| Token | Role |
| --- | --- |
| `background` | A lit desk: a soft vertical gradient with a fixed paper grain over it |
| `primary` | The identity colour. **The only loud colour.** The primary action and the active nav tile |
| `credit` | Green — money owed **to** you |
| `debit` | Red-orange — money **you** owe |
| `warn` | Amber — parse warnings, price mismatches, unresolved quantities |

### Why the identity colour cannot be any hue you like

Three hues are **reserved for meaning**:

```
credit  green       (152)  money owed to you
debit   red-orange  (25)   money you owe
warn    amber       (68)   needs a human decision
```

The identity colour has to sit clearly away from all three, or a coloured
button starts reading as a coloured amount. That is an arithmetic-legibility
constraint, not a taste one — and it is why there is no terracotta, marigold or
forest-green option, however well they would suit a flat in India.

### The palettes

Defined in [`app/palettes.css`](../app/palettes.css), selected by `data-palette`
on `<html>`. A palette **only** changes the identity tokens (`primary` triad,
`accent`, `ring`, `chart-1`) and the faint hue in the desk and rules. It never
touches `credit`, `debit` or `warn` — so money reads identically in all of them.

| Palette | Identity | Notes |
| --- | --- | --- |
| **Plum** (default) | Violet-magenta (318) | Warm, rich, furthest from every reserved hue |
| **Peacock** | Deep teal (208) | Fresh; 56° from credit green, so the two never blur |
| **Wine** | Deep maroon (18) | The warm option. Dark and low-chroma, and it is the one palette that also shifts `debit` toward orange, because its identity hue is the closest to a reserved one |
| **Ink** | Near-black (265) | No identity colour at all, so the only colour on screen is money. Inverts to near-white in dark mode, where a near-black button would vanish |

In demo mode a switcher in the banner writes `data-palette` and remembers it;
an inline boot script applies it before first paint so navigation does not
flash the default. Plum carries no attribute, so production needs none.

`credit` / `debit` / `warn` are semantic and **never decorative**. Colour on a
number is always a claim about the direction of money — and it is always paired
with a `+`/`−` sign, so it never carries the meaning alone.

Dark mode is a real mode, not an inversion: the same desk at night, with
subtler highlights, deeper shadows, and money colours kept bright. It keys off
`prefers-color-scheme`, **not** a `.dark` class — there is no theme switcher, and
a class-based variant made the whole dark palette dead code once already.

## Type

- **Figtree** — the interface. Geometric-humanist with softened terminals, which
  sits naturally against bevelled surfaces without tipping into childish.
- **IBM Plex Mono** — *every rupee amount, everywhere, without exception.*
- **IBM Plex Sans Devanagari** — fallback only, so `डेढ़ प्लेट` in a raw
  utterance renders rather than tofu.

Numbers are the content of this app:

- `.num` — tabular figures + slashed zero, so a column aligns digit-for-digit.
- `.num-display` — the single big number a screen is allowed to have.
- Amounts **never wrap** (`shrink-0 whitespace-nowrap` in `<Amount>`). A squeezed
  column once broke `+₹5,042.59` into a stray `+` above its digits.
- Amounts in a vertical list are **right-aligned**, so two can be compared
  without reading either in full.

## Layout — the bottom dock

Everything that floats at the bottom is positioned from two variables, never
from a hardcoded offset:

```
--nav-h  the nav's height
--dock   --nav-h + env(safe-area-inset-bottom)
```

- `.dock` — the nav itself
- `.above-dock` — a bar pinned directly above the nav (input bar, form actions)
- `.pb-dock` — page content clearing the nav
- `.pb-dock-bar` — page content clearing the nav *and* a bar

This replaced nine pages guessing `pb-24` and two action bars guessing
`bottom-16`. When the nav grew, all of them silently ended up underneath it.

**A component never positions itself and its parent too.** `InputBar` renders a
bar; `AssistantBar` decides where the stack sits. Both doing it is how the input
bar ended up behind the nav.

## Quality floor

Not optional, and not restated per component:

- **One-handed.** Primary actions in the lower third. Buttons default to 44px;
  the previous 32px default was below a comfortable touch target on a phone.
- **Visible focus.** One `:focus-visible` ring, defined once, never removed.
- **Reduced motion respected** globally.
- **Readable contrast** in both themes.
- **No layout zoom on iOS** — inputs ≥16px, `viewportFit: cover`, and
  `env(safe-area-inset-*)` respected top and bottom.
