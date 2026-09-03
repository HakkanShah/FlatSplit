import { NextResponse } from "next/server";
import { requireContext } from "@/lib/data/context";
import { buildStatement, statementToCsv } from "@/lib/data/statement";
import { isISODate } from "@/lib/date/civil";
import { monthKey } from "@/lib/date/ist";

/**
 * CSV export for a month.
 *
 * A route handler rather than a client-side blob, because generating it on the
 * server means RLS decides what the file may contain -- the export cannot show
 * a household anything it could not already read.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ month: string }> },
) {
  const { month } = await params;
  if (!isISODate(month)) {
    return NextResponse.json({ error: "not a month" }, { status: 400 });
  }

  const context = await requireContext();
  const statement = await buildStatement(
    context.householdId,
    context.members.map((m) => ({ id: m.id, displayName: m.displayName })),
    monthKey(month),
  );

  // Leading BOM: without it Excel reads the file as the system codepage and
  // turns any non-ASCII name into mojibake.
  const csv = `﻿${statementToCsv(statement)}`;
  const filename = `flatsplit-${statement.month.slice(0, 7)}.csv`;

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
