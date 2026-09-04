import { cn } from "@/lib/utils";
import { formatRupees, toPaise } from "@/lib/money/paise";

/**
 * A rupee amount.
 *
 * Every amount in the app renders through this. It is the render boundary
 * named in non-negotiable #1 -- the one place paise become rupees -- and it
 * carries the tabular-mono treatment from the design tokens so a column of
 * amounts lines up digit-for-digit.
 *
 * The prop accepts `string | number | bigint` because of the RSC boundary:
 * `bigint` cannot be serialised into a Client Component's props, so server
 * code passes the paise as a string. `toPaise` rejects anything that is not an
 * exact integer, so a float cannot sneak in through the loose prop type.
 */
export type AmountProps = {
  readonly paise: bigint | string | number;
  /** Colour by direction. `credit` is owed to you, `debit` is owed by you. */
  readonly tone?: "default" | "muted" | "credit" | "debit" | "auto";
  readonly size?: "sm" | "base" | "lg" | "display";
  /** Show a leading + on positive amounts. Useful only in balance lists. */
  readonly signed?: boolean;
  readonly symbol?: boolean;
  readonly showPaise?: boolean;
  readonly className?: string;
};

const SIZES = {
  sm: "text-[0.8125rem]",
  base: "text-sm",
  lg: "text-lg font-medium",
  display: "num-display",
} as const;

export function Amount({
  paise,
  tone = "default",
  size = "base",
  signed = false,
  symbol = true,
  showPaise = true,
  className,
}: AmountProps) {
  const value = toPaise(paise);

  const resolvedTone =
    tone === "auto" ? (value > 0n ? "credit" : value < 0n ? "debit" : "muted") : tone;

  const body = formatRupees(value, { symbol, paise: showPaise });
  const prefix = signed && value > 0n ? "+" : "";

  return (
    <span
      className={cn(
        size === "display" ? "num-display" : "num",
        size !== "display" && SIZES[size],
        resolvedTone === "muted" && "text-muted-foreground",
        resolvedTone === "credit" && "text-credit",
        resolvedTone === "debit" && "text-debit",
        // Never let an amount break: a squeezed column used to wrap the sign
        // onto its own line, so "+₹5,042.59" read as a stray "+" above a number.
        "shrink-0 whitespace-nowrap tabular-nums",
        className,
      )}
      // Screen readers should hear "45 rupees 50 paise", not "rupee four five".
      aria-label={spokenAmount(value)}
    >
      <span aria-hidden="true">
        {prefix}
        {body}
      </span>
    </span>
  );
}

function spokenAmount(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const rupees = abs / 100n;
  const paise = abs % 100n;

  const parts = [`${rupees} rupee${rupees === 1n ? "" : "s"}`];
  if (paise > 0n) parts.push(`${paise} paise`);
  return `${negative ? "minus " : ""}${parts.join(" ")}`;
}

/**
 * A quantity, in the same numeric face as amounts so a line reads as one row
 * of figures. Trailing zeros are trimmed: 1.50 plates reads as 1.5, and 13.00
 * rotis as 13.
 */
export function Quantity({
  value,
  unit,
  className,
}: {
  readonly value: number;
  readonly unit?: string;
  readonly className?: string;
}) {
  const trimmed = Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  return (
    <span className={cn("num text-sm", className)}>
      {trimmed}
      {unit ? <span className="text-muted-foreground"> {unit}</span> : null}
    </span>
  );
}
