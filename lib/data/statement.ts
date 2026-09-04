import { createClient } from "@/lib/supabase/server";
import { toPaise, formatRupees, type Paise } from "@/lib/money/paise";
import { settle, type Transfer } from "@/lib/money/settle";
import { endOfMonth, type ISODate } from "@/lib/date/civil";
import { formatMonthLong, monthKey } from "@/lib/date/ist";
import { isDemoMode } from "@/lib/demo/mode";
import { demoStatement } from "@/lib/demo/reads";

/**
 * The month-end statement.
 *
 * Three blocks, in the order the flat argues about them:
 *   1. Paripati's grand total, and what each person owes inside it
 *   2. Bills, with each person's share and the weight behind it
 *   3. The final settlement: who pays whom
 *
 * The whole computation is snapshotted into `monthly_statements.snapshot` when
 * the month is locked, so the statement stays reproducible byte-for-byte even
 * if the underlying rows are later corrected. That is the point of locking.
 */

export type StatementMemberFood = {
  readonly memberId: string;
  readonly displayName: string;
  readonly vendorPaise: Paise;
  readonly homePaise: Paise;
  readonly totalPaise: Paise;
};

export type StatementBill = {
  readonly id: string;
  readonly label: string;
  readonly category: string;
  readonly periodStart: ISODate;
  readonly periodEnd: ISODate;
  readonly totalPaise: Paise;
  readonly splitRule: string;
  readonly paidByMemberId: string | null;
  readonly shares: readonly {
    readonly memberId: string;
    readonly displayName: string;
    readonly weight: number;
    readonly amountPaise: Paise;
  }[];
};

export type Statement = {
  readonly month: ISODate;
  readonly monthLabel: string;
  readonly vendors: readonly {
    readonly vendorId: string;
    readonly name: string;
    readonly totalPaise: Paise;
    readonly orderCount: number;
  }[];
  readonly food: readonly StatementMemberFood[];
  readonly foodTotalPaise: Paise;
  readonly bills: readonly StatementBill[];
  readonly billsTotalPaise: Paise;
  readonly transfers: readonly Transfer[];
  readonly balances: readonly {
    readonly memberId: string;
    readonly displayName: string;
    readonly netPaise: Paise;
  }[];
  readonly lockedAt: string | null;
  readonly imbalancePaise: Paise | null;
};

export async function buildStatement(
  householdId: string,
  members: readonly { id: string; displayName: string }[],
  anyDateInMonth: ISODate,
): Promise<Statement> {
  if (isDemoMode()) return demoStatement(members, anyDateInMonth);

  const month = monthKey(anyDateInMonth);
  const periodEnd = endOfMonth(month);
  const supabase = await createClient();

  const nameOf = (id: string) =>
    members.find((m) => m.id === id)?.displayName ?? "Unknown";

  const [foodRows, vendorRows, billRows, vendorNames, statementRow, balanceRows] =
    await Promise.all([
      supabase
        .from("v_member_month_food")
        .select("member_id, vendor_id, source, amount_paise")
        .eq("household_id", householdId)
        .eq("month", month),
      supabase
        .from("v_vendor_month_total")
        .select("vendor_id, total_paise, order_count")
        .eq("household_id", householdId)
        .eq("month", month),
      supabase
        .from("bills")
        .select(
          `id, label, category, period_start, period_end, total_paise, split_rule,
           paid_by_member_id,
           bill_shares ( member_id, weight, amount_paise )`,
        )
        .eq("household_id", householdId)
        .eq("status", "confirmed")
        // A bill counts toward the month it starts in, which is how the flat
        // already thinks about "the August electricity bill".
        .gte("period_start", month)
        .lte("period_start", periodEnd)
        .order("period_start"),
      supabase.from("vendors").select("id, name").eq("household_id", householdId),
      supabase
        .from("monthly_statements")
        .select("locked_at")
        .eq("household_id", householdId)
        .eq("month", month)
        .maybeSingle(),
      supabase
        .from("v_member_balances")
        .select("member_id, net_paise")
        .eq("household_id", householdId),
    ]);

  for (const result of [foodRows, vendorRows, billRows, vendorNames, balanceRows]) {
    if (result.error) throw result.error;
  }

  // --- food -----------------------------------------------------------------
  const foodByMember = new Map<string, { vendor: bigint; home: bigint }>();
  for (const row of foodRows.data ?? []) {
    if (!row.member_id) continue;
    const current = foodByMember.get(row.member_id) ?? { vendor: 0n, home: 0n };
    const amount = toPaise(row.amount_paise ?? 0);
    if (row.source === "home_cooked") current.home += amount;
    else current.vendor += amount;
    foodByMember.set(row.member_id, current);
  }

  const food: StatementMemberFood[] = members
    .map((m) => {
      const row = foodByMember.get(m.id) ?? { vendor: 0n, home: 0n };
      return {
        memberId: m.id,
        displayName: m.displayName,
        vendorPaise: row.vendor as Paise,
        homePaise: row.home as Paise,
        totalPaise: (row.vendor + row.home) as Paise,
      };
    })
    .filter((f) => f.totalPaise > 0n)
    .sort((a, b) => Number(b.totalPaise - a.totalPaise));

  const foodTotalPaise = food.reduce<bigint>((a, f) => a + f.totalPaise, 0n) as Paise;

  const vendors = (vendorRows.data ?? [])
    .filter((v): v is typeof v & { vendor_id: string } => v.vendor_id !== null)
    .map((v) => ({
      vendorId: v.vendor_id,
      name: (vendorNames.data ?? []).find((n) => n.id === v.vendor_id)?.name ?? "Vendor",
      totalPaise: toPaise(v.total_paise ?? 0),
      orderCount: Number(v.order_count ?? 0),
    }));

  // --- bills ----------------------------------------------------------------
  const bills: StatementBill[] = (billRows.data ?? []).map((b) => ({
    id: b.id,
    label: b.label,
    category: b.category,
    periodStart: b.period_start,
    periodEnd: b.period_end,
    totalPaise: toPaise(b.total_paise),
    splitRule: b.split_rule,
    paidByMemberId: b.paid_by_member_id,
    shares: (b.bill_shares ?? [])
      .map((s) => ({
        memberId: s.member_id,
        displayName: nameOf(s.member_id),
        weight: Number(s.weight),
        amountPaise: toPaise(s.amount_paise),
      }))
      .sort((x, y) => Number(y.amountPaise - x.amountPaise)),
  }));

  const billsTotalPaise = bills.reduce<bigint>((a, b) => a + b.totalPaise, 0n) as Paise;

  // --- settlement -----------------------------------------------------------
  // Deliberately the *running* balance across all time, not just this month:
  // what people want at month end is one number each, settling everything
  // outstanding, not a per-month figure that ignores last month's arrears.
  const balances = members.map((m) => ({
    memberId: m.id,
    displayName: m.displayName,
    netPaise: toPaise(
      (balanceRows.data ?? []).find((r) => r.member_id === m.id)?.net_paise ?? 0,
    ),
  }));

  const checksum = balances.reduce<bigint>((a, b) => a + b.netPaise, 0n);
  const transfers =
    checksum === 0n
      ? settle(balances.map((b) => ({ memberId: b.memberId, netPaise: b.netPaise })))
      : [];

  return {
    month,
    monthLabel: formatMonthLong(month),
    vendors,
    food,
    foodTotalPaise,
    bills,
    billsTotalPaise,
    transfers,
    balances,
    lockedAt: statementRow.data?.locked_at ?? null,
    imbalancePaise: checksum === 0n ? null : (checksum as Paise),
  };
}

/**
 * CSV export.
 *
 * Amounts are written as plain decimal rupees with no symbol or grouping, so
 * a spreadsheet reads them as numbers rather than text. Fields are quoted and
 * embedded quotes doubled, per RFC 4180 -- a flat name containing a comma
 * should not shift every column.
 */
export function statementToCsv(statement: Statement): string {
  const rows: string[][] = [];

  rows.push([`FlatSplit statement`, statement.monthLabel]);
  rows.push([]);

  rows.push(["Food"]);
  rows.push(["Person", "Vendor", "Home cooked", "Total"]);
  for (const f of statement.food) {
    rows.push([
      f.displayName,
      rupees(f.vendorPaise),
      rupees(f.homePaise),
      rupees(f.totalPaise),
    ]);
  }
  rows.push(["Total", "", "", rupees(statement.foodTotalPaise)]);
  rows.push([]);

  for (const vendor of statement.vendors) {
    rows.push([`${vendor.name} grand total`, rupees(vendor.totalPaise), `${vendor.orderCount} orders`]);
  }
  rows.push([]);

  rows.push(["Bills"]);
  rows.push(["Bill", "Period", "Total", "Person", "Weight", "Share"]);
  for (const bill of statement.bills) {
    for (const share of bill.shares) {
      rows.push([
        bill.label,
        `${bill.periodStart} to ${bill.periodEnd}`,
        rupees(bill.totalPaise),
        share.displayName,
        String(share.weight),
        rupees(share.amountPaise),
      ]);
    }
  }
  rows.push([]);

  rows.push(["Settlement"]);
  rows.push(["From", "To", "Amount"]);
  for (const t of statement.transfers) {
    rows.push([
      nameIn(statement, t.from),
      nameIn(statement, t.to),
      rupees(t.amountPaise),
    ]);
  }

  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

function csvCell(value: string): string {
  return `"${sanitiseForSpreadsheet(value).replace(/"/g, '""')}"`;
}

/** Characters that make a spreadsheet treat a cell as a formula. */
const RISKY_LEADING_CHARS = new Set(["=", "+", "-", "@", "\t", "\r", "\n"]);

/**
 * Defuse spreadsheet formula injection.
 *
 * Member names, bill labels and notes are typed by users and end up in a file
 * people open in Excel or Sheets. A cell beginning `=`, `+`, `-`, `@` or a
 * control character is parsed as a formula there -- `=HYPERLINK(...)` in a
 * flatmate's display name would run on whoever opens the month statement.
 * Quoting alone does not stop it, because several importers strip the quotes
 * before evaluating. Prefixing with an apostrophe forces the cell to text; it
 * is the standard mitigation and spreadsheets hide the character.
 */
export function sanitiseForSpreadsheet(value: string): string {
  const first = value[0];
  return first !== undefined && RISKY_LEADING_CHARS.has(first) ? `'${value}` : value;
}

/** Plain decimal rupees, no symbol -- so spreadsheets parse it as a number. */
function rupees(value: Paise): string {
  return formatRupees(value, { symbol: false }).replace(/,/g, "");
}

function nameIn(statement: Statement, memberId: string): string {
  return statement.balances.find((b) => b.memberId === memberId)?.displayName ?? "Unknown";
}

/**
 * A plain-text summary to paste into the flat's WhatsApp group.
 *
 * No markdown: WhatsApp does not render it, and asterisks meant as bold end up
 * as literal asterisks in the message everyone reads.
 */
export function statementToText(statement: Statement): string {
  const lines: string[] = [`FlatSplit — ${statement.monthLabel}`, ""];

  for (const vendor of statement.vendors) {
    lines.push(`${vendor.name}: ${formatRupees(vendor.totalPaise)} (${vendor.orderCount} orders)`);
  }
  if (statement.vendors.length > 0) lines.push("");

  lines.push("Food per person");
  for (const f of statement.food) {
    lines.push(`  ${f.displayName}: ${formatRupees(f.totalPaise)}`);
  }

  if (statement.bills.length > 0) {
    lines.push("", "Bills");
    for (const bill of statement.bills) {
      lines.push(`  ${bill.label}: ${formatRupees(bill.totalPaise)}`);
    }
  }

  if (statement.transfers.length > 0) {
    lines.push("", "Settle up");
    for (const t of statement.transfers) {
      lines.push(
        `  ${nameIn(statement, t.from)} → ${nameIn(statement, t.to)}: ${formatRupees(t.amountPaise)}`,
      );
    }
  } else {
    lines.push("", "Everyone is square.");
  }

  return lines.join("\n");
}
