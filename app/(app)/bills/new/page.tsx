import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireContext } from "@/lib/data/context";
import { createBill, previewBillSplit } from "@/lib/actions/bills";
import { BillForm } from "@/components/bills/bill-form";
import { todayIST, monthKey } from "@/lib/date/ist";
import { endOfMonth } from "@/lib/date/civil";

export default async function NewBillPage() {
  const context = await requireContext();
  const today = todayIST();
  const start = monthKey(today);

  return (
    <div className="px-4 pb-6 pt-5">
      <Link
        href="/bills"
        className="tap -ml-2 inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden="true" />
        Bills
      </Link>

      <h1 className="mb-1 mt-3 text-xl font-semibold tracking-tight">Add a bill</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Utilities are split by days present, so anyone away pays less.
      </p>

      <BillForm
        members={context.members.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          isResident: m.isResident,
        }))}
        defaultPeriodStart={start}
        defaultPeriodEnd={endOfMonth(start)}
        preview={previewBillSplit}
        submit={createBill}
      />
    </div>
  );
}
