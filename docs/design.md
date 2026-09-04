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

One scheme, light only, warm and genuinely bright.

| Token | Role |
| --- | --- |
| `background` | A sunlit desk: a soft vertical gradient with a fixed paper grain over it |
| `primary` | **Tangerine.** The identity colour, and the only loud one — the primary action and the active nav tile |
| `credit` | Deep green — money owed **to** you |
| `debit` | Crimson — money **you** owe |
| `warn` | Amber — parse warnings, price mismatches, unresolved quantities |

Tangerine because this is a ledger about food, and warm reads as domestic
rather than corporate. It sits at L 0.560 specifically: measured, not guessed —
at 0.585 white text on it came out at 4.41:1, just under the 4.5 AA floor for
button text. A lighter orange would have needed dark text and read as a hazard
sign.

### The one colour rule that matters

Only `credit` and `debit` ever colour a **number**, so the pair that must stay
unmistakable is those two against each other — not either against the brand.
That is why `debit` is crimson (hue 12) rather than the usual red-orange: it
keeps a clear distance from the tangerine primary at 48, which appears only as
a solid button or tile and never as a figure.

Colour never carries meaning alone: every signed amount also shows `+` or `−`.

### Light only, deliberately

There is no dark mode and no theme switcher. The `dark` variant is pointed at a
`.dark` ancestor that nothing ever adds, which makes it permanently inert —
that matters, because the shadcn primitives ship `dark:` utilities of their own
and leaving the variant on its Tailwind default would fire them on any phone set
to dark, half-theming the interface with no dark palette behind it.

Measured contrast, all passing AA:

```
white on primary (buttons)  4.90
credit on paper             4.92
debit on paper              5.86
muted on paper              5.83
ink on paper               15.71
```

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
- **Readable contrast**, measured rather than eyeballed (see Palette).
- **No layout zoom on iOS** — inputs ≥16px, `viewportFit: cover`, and
  `env(safe-area-inset-*)` respected top and bottom.
