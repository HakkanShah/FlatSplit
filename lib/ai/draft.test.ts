import { describe, expect, it } from "vitest";
import { buildDraft, type DraftContext } from "./draft";
import { validateToolCall } from "./parse";
import type { PricedMenuItem } from "@/lib/money/menu";
import type { Paise } from "@/lib/money/paise";
import type { ResolvableMember } from "./resolve";

/**
 * The acceptance tests from Section 9 of the brief.
 *
 * Fixtures, not a live API: the tool-call payloads below are exactly what the
 * model is expected to return for each sentence, and everything downstream of
 * that is deterministic. CI never calls a model.
 */

const p = (n: bigint): Paise => n as Paise;

const members: ResolvableMember[] = [
  { id: "m-hakkan", displayName: "Hakkan", isResident: true, joinedOn: "2024-01-01", leftOn: null },
  { id: "m-suman", displayName: "Suman", isResident: true, joinedOn: "2024-01-01", leftOn: null },
  { id: "m-jj", displayName: "JJ", isResident: true, joinedOn: "2024-01-01", leftOn: null },
];

const menu: PricedMenuItem[] = [
  {
    id: "i-roti",
    name: "roti",
    unitLabel: "piece",
    allowsFractional: false,
    aliases: ["rooti", "ruti", "chapati"],
    prices: [{ unitPricePaise: p(800n), effectiveFrom: "2024-01-01", effectiveTo: null }],
  },
  {
    id: "i-chana",
    name: "chana",
    unitLabel: "plate",
    allowsFractional: true,
    aliases: ["chola"],
    prices: [{ unitPricePaise: p(2900n), effectiveFrom: "2024-01-01", effectiveTo: null }],
  },
  {
    id: "i-veg-rice",
    name: "veg rice",
    unitLabel: "plate",
    allowsFractional: true,
    aliases: [],
    prices: [{ unitPricePaise: p(4500n), effectiveFrom: "2024-01-01", effectiveTo: null }],
  },
];

const context: DraftContext = {
  householdId: "h1",
  members,
  memberNames: new Map(members.map((m) => [m.id, m.displayName])),
  absences: [],
  menu,
  vendors: [{ id: "v-paripati", name: "Paripati" }],
  today: "2026-08-12",
  speakerMemberId: "m-hakkan",
  existingMeals: [],
  lockedMonths: [],
};

/** "aaj raat Paripati se 13 roti aur 1½ plate chana, 4 roti Suman, 4 roti JJ,
 *   5 roti Hakkan, sabne aadha plate chana" */
function paripatiCall(rotiPerPerson: string[] = ["4", "4", "5"]) {
  return {
    dateHint: "today" as const,
    explicitDate: null,
    mealType: "dinner" as const,
    vendorName: "Paripati",
    lines: [
      {
        itemName: "roti",
        totalQuantity: "13",
        statedUnitPrice: null,
        perPerson: [
          { person: "Suman", quantity: rotiPerPerson[0] as string },
          { person: "JJ", quantity: rotiPerPerson[1] as string },
          { person: "Hakkan", quantity: rotiPerPerson[2] as string },
        ],
      },
      {
        itemName: "chana",
        totalQuantity: "1½",
        statedUnitPrice: null,
        perPerson: [{ person: "sabne", quantity: "aadha" }],
      },
    ],
  };
}

describe("acceptance: the Paripati sentence", () => {
  it("produces 2 line items, 3 members, quantities 4/4/5 and 0.5 each, no warnings", () => {
    const draft = buildDraft("log_vendor_meal", paripatiCall(), context);

    expect(draft.warnings).toEqual([]);
    expect(draft.canConfirm).toBe(true);
    expect(draft.preview.lines).toHaveLength(2);

    const roti = draft.preview.lines?.[0];
    expect(roti?.quantity).toBe(13);
    expect(roti?.shares).toHaveLength(3);
    expect(roti?.shares.map((s) => s.quantity).sort()).toEqual([4, 4, 5]);

    const chana = draft.preview.lines?.[1];
    expect(chana?.quantity).toBe(1.5);
    expect(chana?.shares).toHaveLength(3);
    expect(chana?.shares.map((s) => s.quantity)).toEqual([0.5, 0.5, 0.5]);
  });

  it("prices it correctly and the shares sum to the total", () => {
    const draft = buildDraft("log_vendor_meal", paripatiCall(), context);

    // 13 roti @ 8.00 = 104.00; 1.5 chana @ 29.00 = 43.50.
    expect(draft.preview.totalPaise).toBe("14750");

    const totals = draft.preview.memberTotals ?? [];
    const byName = new Map(totals.map((t) => [t.displayName, t.amountPaise]));
    expect(byName.get("Hakkan")).toBe("5450");
    expect(byName.get("JJ")).toBe("4650");
    expect(byName.get("Suman")).toBe("4650");

    const sum = totals.reduce((a, t) => a + BigInt(t.amountPaise), 0n);
    expect(sum).toBe(14_750n);
  });

  it("expands 'sabne' to a per-person quantity, not a total to divide", () => {
    // "sabne aadha plate" means half a plate EACH -- three halves is the 1.5
    // plates ordered. Reading it as "half a plate between them" would balance
    // to 0.5 and reject a perfectly good order.
    const draft = buildDraft("log_vendor_meal", paripatiCall(), context);
    const chana = draft.preview.lines?.[1];
    expect(chana?.shares.every((s) => s.quantity === 0.5)).toBe(true);
  });

  it("builds a payload the write RPC can take verbatim", () => {
    const draft = buildDraft("log_vendor_meal", paripatiCall(), context);
    expect(draft.payload).toMatchObject({
      meal_date: "2026-08-12",
      meal_type: "dinner",
      source: "vendor",
      vendor_id: "v-paripati",
      total_paise: 14_750,
    });
  });
});

describe("acceptance: 4 + 4 + 4 does not add up to 13", () => {
  it("is blocked with a quantity mismatch naming the missing roti", () => {
    const draft = buildDraft("log_vendor_meal", paripatiCall(["4", "4", "4"]), context);

    expect(draft.canConfirm).toBe(false);

    const mismatch = draft.warnings.find((w) => w.code === "quantity_mismatch");
    expect(mismatch?.severity).toBe("blocking");
    expect(mismatch?.message).toMatch(/1 unassigned/);

    // And it offers the one-tap resolution rather than applying it silently.
    expect(mismatch?.actions?.[0]).toMatchObject({ kind: "share_remainder" });
  });

  it("also catches over-assignment", () => {
    const draft = buildDraft("log_vendor_meal", paripatiCall(["5", "5", "5"]), context);
    const mismatch = draft.warnings.find((w) => w.code === "quantity_mismatch");
    expect(mismatch?.message).toMatch(/More roti assigned/);
  });
});

describe("acceptance: no per-person breakdown", () => {
  it("asks who ate it rather than splitting evenly", () => {
    // "kal lunch me 3 veg rice"
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "yesterday",
        explicitDate: null,
        mealType: "lunch",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "veg rice",
            totalQuantity: "3",
            statedUnitPrice: null,
            perPerson: [],
          },
        ],
      },
      context,
    );

    expect(draft.canConfirm).toBe(false);
    const missing = draft.warnings.find((w) => w.code === "missing_split");
    expect(missing?.severity).toBe("blocking");
    expect(missing?.message).toMatch(/Who ate the veg rice/);

    // Crucially: no silent equal split was produced.
    expect(draft.preview.lines).toEqual([]);
  });

  it("resolves 'kal' to yesterday", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "yesterday",
        explicitDate: null,
        mealType: "lunch",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "veg rice",
            totalQuantity: "3",
            statedUnitPrice: null,
            perPerson: [{ person: "Hakkan", quantity: "3" }],
          },
        ],
      },
      context,
    );
    expect(draft.preview.date).toBe("2026-08-11");
  });
});

describe("acceptance: an unknown person", () => {
  it("offers to add them as a guest and does not create a member", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "today",
        explicitDate: null,
        mealType: "dinner",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "roti",
            totalQuantity: "4",
            statedUnitPrice: null,
            perPerson: [{ person: "Priyanka", quantity: "4" }],
          },
        ],
      },
      context,
    );

    expect(draft.canConfirm).toBe(false);
    const unknown = draft.warnings.find((w) => w.code === "unknown_person");
    expect(unknown?.severity).toBe("blocking");
    expect(unknown?.actions?.[0]).toMatchObject({ kind: "add_guest", name: "Priyanka" });

    // Nothing was written, and no member id was invented.
    expect(draft.payload).toBeNull();
  });
});

describe("acceptance: an unknown item", () => {
  it("asks for a price and does not invent one", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "today",
        explicitDate: null,
        mealType: "dinner",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "biryani",
            totalQuantity: "2",
            statedUnitPrice: null,
            perPerson: [{ person: "Hakkan", quantity: "2" }],
          },
        ],
      },
      context,
    );

    expect(draft.canConfirm).toBe(false);
    const unknown = draft.warnings.find((w) => w.code === "unknown_item");
    expect(unknown?.severity).toBe("blocking");
    expect(unknown?.message).toMatch(/not on the menu/);
    expect(unknown?.actions?.some((a) => a.kind === "set_price")).toBe(true);
    expect(draft.payload).toBeNull();
  });
});

describe("prices", () => {
  it("uses the stated price for this order and warns that the menu differs", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "today",
        explicitDate: null,
        mealType: "dinner",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "roti",
            totalQuantity: "2",
            statedUnitPrice: "9",
            perPerson: [{ person: "Hakkan", quantity: "2" }],
          },
        ],
      },
      context,
    );

    expect(draft.canConfirm).toBe(true);
    const differs = draft.warnings.find((w) => w.code === "price_differs");
    expect(differs?.severity).toBe("advisory");
    expect(differs?.message).toMatch(/menu says ₹8.00/);
    // The user's price wins for this entry: 2 × 9.00.
    expect(draft.preview.totalPaise).toBe("1800");
  });
});

describe("fractions", () => {
  it("rejects half a roti", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      {
        dateHint: "today",
        explicitDate: null,
        mealType: "dinner",
        vendorName: "Paripati",
        lines: [
          {
            itemName: "roti",
            totalQuantity: "aadha",
            statedUnitPrice: null,
            perPerson: [{ person: "Hakkan", quantity: "aadha" }],
          },
        ],
      },
      context,
    );

    expect(draft.canConfirm).toBe(false);
    expect(draft.warnings.find((w) => w.code === "fraction_not_allowed")).toBeDefined();
  });
});

describe("duplicate detection", () => {
  it("warns and offers replace or add-as-second, without blocking", () => {
    const withExisting: DraftContext = {
      ...context,
      existingMeals: [
        { id: "meal-1", mealDate: "2026-08-12", mealType: "dinner", vendorId: "v-paripati" },
      ],
    };

    const draft = buildDraft("log_vendor_meal", paripatiCall(), withExisting);
    const duplicate = draft.warnings.find((w) => w.code === "duplicate_entry");

    expect(duplicate?.severity).toBe("advisory");
    expect(duplicate?.actions?.map((a) => a.kind)).toEqual(["replace_entry", "add_as_second"]);
    // Advisory, so a genuine second order can still be confirmed.
    expect(draft.canConfirm).toBe(true);
  });
});

describe("the month lock blocks the AI path too", () => {
  it("cannot be confirmed into a locked month", () => {
    const locked: DraftContext = { ...context, lockedMonths: ["2026-08-01"] };
    const draft = buildDraft("log_vendor_meal", paripatiCall(), locked);

    expect(draft.canConfirm).toBe(false);
    const lock = draft.warnings.find((w) => w.code === "month_locked");
    expect(lock?.severity).toBe("blocking");
    expect(lock?.message).toMatch(/August 2026 is locked/);
  });
});

describe("date sanity", () => {
  it("flags an entry far in the past without blocking it", () => {
    const draft = buildDraft(
      "log_vendor_meal",
      { ...paripatiCall(), dateHint: "explicit", explicitDate: "2026-05-01" },
      context,
    );
    const old = draft.warnings.find((w) => w.code === "date_far_past");
    expect(old?.severity).toBe("advisory");
    expect(draft.canConfirm).toBe(true);
  });
});

describe("absence and payment drafts", () => {
  it("builds an absence", () => {
    const draft = buildDraft(
      "log_absence",
      { person: "Suman", startDate: "2026-08-01", endDate: "2026-08-15", note: null },
      context,
    );
    expect(draft.canConfirm).toBe(true);
    expect(draft.payload).toMatchObject({
      member_id: "m-suman",
      start_date: "2026-08-01",
      end_date: "2026-08-15",
    });
  });

  it("builds a payment and refuses one to yourself", () => {
    const ok = buildDraft(
      "record_payment",
      {
        from: "JJ",
        to: "Hakkan",
        statedAmount: "500",
        dateHint: "today",
        explicitDate: null,
        method: "upi",
      },
      context,
    );
    expect(ok.payload).toMatchObject({ amount_paise: 50_000, from_member_id: "m-jj" });

    const silly = buildDraft(
      "record_payment",
      {
        from: "JJ",
        to: "JJ",
        statedAmount: "500",
        dateHint: "today",
        explicitDate: null,
        method: "upi",
      },
      context,
    );
    expect(silly.canConfirm).toBe(false);
  });
});

describe("tool call validation", () => {
  it("accepts a well-formed call", () => {
    const result = validateToolCall("log_vendor_meal", paripatiCall());
    expect(result.ok).toBe(true);
  });

  it("rejects an unknown tool", () => {
    expect(validateToolCall("drop_tables", {})).toMatchObject({ ok: false });
  });

  it("rejects a call missing required fields", () => {
    expect(validateToolCall("log_vendor_meal", { dateHint: "today" })).toMatchObject({
      ok: false,
    });
  });

  it("rejects a model that tries to supply a computed total", () => {
    // There is no field for it, so extra keys are simply dropped by the schema
    // -- the amount can never reach the money engine.
    const result = validateToolCall("log_vendor_meal", {
      ...paripatiCall(),
      totalPaise: 999_999,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload).not.toHaveProperty("totalPaise");
    }
  });
});
