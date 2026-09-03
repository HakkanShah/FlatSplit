# FlatSplit — design direction

A ledger three friends share, not a fintech dashboard. It replaces a notebook on
a shelf. It should feel **quick and trustworthy**: fast to write to, obvious to
read back, and never clever about money.

Tokens live in [`app/globals.css`](../app/globals.css). This file explains what
the tokens are for so components stay consistent.

## Palette

Cool paper, ink-blue text, one loud accent.

| Token | Role |
| --- | --- |
| `background` | Cool near-white (`oklch(0.984 0.003 250)`). Deliberately **not** cream — this is ruled office stock, not a recipe blog. |
| `foreground` | Deep blue-black ink. |
| `primary` | Ink blue. **The only loud colour in the app.** Spend it on the daily input bar and at most one primary action per screen. |
| `rule` / `rule-strong` | Hairlines. These carry structure that a shadow would carry elsewhere. |
| `credit` | Green — money owed **to** you. |
| `debit` | Red-orange — money **you** owe. |
| `warn` | Amber — parse warnings, price mismatches, unresolved quantities. |

`credit` / `debit` / `warn` are semantic and are **never used decoratively**. If
a colour appears on a number, it is making a claim about direction of money.

Dark mode is a real mode, not an inversion: a deep blue-black desk, with the
same hierarchy. Both modes are contrast-checked at body size.

## Type

Two roles from one superfamily — IBM Plex.

- **IBM Plex Sans** — the interface. Quiet, sturdy, at home on a records form.
- **IBM Plex Mono** — *every rupee amount, everywhere, without exception.*
- **IBM Plex Sans Devanagari** — fallback only, so `डेढ़ प्लेट` in a raw
  utterance renders rather than tofu.

Numbers are the content of this app, so they get their own treatment:

- `.num` — tabular figures + slashed zero. A column of amounts aligns
  digit-for-digit and `0` never reads as `O`.
- `.num-display` — the single big number a screen is allowed to have (your
  month-to-date on Today; the grand total on Statement).
- **Amounts in a vertical list are always right-aligned**, so paise line up and
  two amounts can be compared by eye without reading either one.

## Structure

- **Hairlines, not shadows.** The default container is a ruled row
  (`.ruled > * + *`), not a card. Reach for a card only when content genuinely
  needs to detach from the page.
- **Exactly one elevated element:** the daily input bar (`.lift-input`). If a
  second thing on screen floats, one of them is wrong.
- **Tight radii** (`--radius: 0.5rem`). A ledger has corners.

## Explicit non-goals

The brief called these out; they are banned:

- Cream background, serif display face, terracotta accent.
- Identical rounded cards with the same soft shadow for every piece of content.
- All-caps eyebrow labels above every section.
- Arrows appended to button text (`Continue →`).

## Quality floor

Not optional, and not stated per-component:

- **One-handed.** Primary actions sit in the lower third. `.tap` (44px) on every
  interactive row.
- **Visible focus.** A single `:focus-visible` ring, defined once, never removed.
- **Reduced motion respected** globally via `prefers-reduced-motion`.
- **Readable contrast** in both themes.
- **No layout zoom on iOS** — inputs are ≥16px, `viewportFit: cover`, and the
  page respects `env(safe-area-inset-*)`.
