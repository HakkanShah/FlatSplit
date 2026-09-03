import { describe, expect, it } from "vitest";
import { SettlementError, netBalances, settle, type Balance } from "./settle";
import type { Paise } from "./paise";

const p = (n: bigint): Paise => n as Paise;
const bal = (memberId: string, netPaise: bigint): Balance => ({
  memberId,
  netPaise: p(netPaise),
});

describe("settle", () => {
  it("settles a simple two-person debt in one transfer", () => {
    expect(settle([bal("hakkan", 50_000n), bal("jj", -50_000n)])).toEqual([
      { from: "jj", to: "hakkan", amountPaise: 50_000n },
    ]);
  });

  it("settles the flat in n - 1 transfers", () => {
    // Hakkan fronted the month; the other two owe him.
    const transfers = settle([
      bal("hakkan", 120_000n),
      bal("suman", -45_000n),
      bal("jj", -75_000n),
    ]);

    expect(transfers).toEqual([
      { from: "jj", to: "hakkan", amountPaise: 75_000n },
      { from: "suman", to: "hakkan", amountPaise: 45_000n },
    ]);
    expect(transfers).toHaveLength(2);
  });

  it("splits one debtor across two creditors", () => {
    const transfers = settle([
      bal("hakkan", 60_000n),
      bal("suman", 40_000n),
      bal("jj", -100_000n),
    ]);

    expect(transfers).toEqual([
      { from: "jj", to: "hakkan", amountPaise: 60_000n },
      { from: "jj", to: "suman", amountPaise: 40_000n },
    ]);
  });

  it("returns nothing when everyone is square", () => {
    expect(settle([bal("a", 0n), bal("b", 0n)])).toEqual([]);
    expect(settle([])).toEqual([]);
  });

  it("is deterministic regardless of input order", () => {
    const rows = [bal("hakkan", 120_000n), bal("suman", -45_000n), bal("jj", -75_000n)];
    const shuffled = [rows[2] as Balance, rows[0] as Balance, rows[1] as Balance];
    expect(settle(shuffled)).toEqual(settle(rows));
  });

  it("refuses to settle a ledger that does not balance", () => {
    // A non-zero sum means money was created or destroyed upstream. Settling
    // anyway would quietly push the error onto whoever sorts last.
    expect(() => settle([bal("a", 100n), bal("b", -99n)])).toThrow(/do not sum to zero/);
  });

  it("rejects duplicate members", () => {
    expect(() => settle([bal("a", 100n), bal("a", -100n)])).toThrow(SettlementError);
  });

  it("carries odd paise without losing them", () => {
    const transfers = settle([bal("a", 1n), bal("b", 1n), bal("c", -2n)]);
    expect(transfers.reduce((s, t) => s + t.amountPaise, 0n)).toBe(2n);
  });
});

describe("settle — property: always zeroes out, never exceeds n - 1", () => {
  it("holds over 500 random balance sets", () => {
    let seed = 0x2545f491;
    const rand = (): number => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x1_0000_0000;
    };

    for (let run = 0; run < 500; run++) {
      const n = 2 + Math.floor(rand() * 7);
      const raw: bigint[] = Array.from({ length: n }, () =>
        BigInt(Math.floor((rand() - 0.5) * 2_000_000)),
      );

      // Force the set to balance by absorbing the drift into the last member,
      // exactly as a real ledger does.
      const drift = raw.reduce((a, b) => a + b, 0n);
      raw[n - 1] = (raw[n - 1] as bigint) - drift;

      const balances = raw.map((net, i) => bal(`m${String(i).padStart(2, "0")}`, net));
      const transfers = settle(balances);

      expect(transfers.length).toBeLessThanOrEqual(n - 1);

      // Replay the transfers against the opening balances: everyone must land
      // on exactly zero.
      const ledger = new Map(balances.map((b) => [b.memberId, b.netPaise as bigint]));
      for (const t of transfers) {
        expect(t.amountPaise > 0n).toBe(true);
        expect(t.from).not.toBe(t.to);
        ledger.set(t.from, (ledger.get(t.from) as bigint) + t.amountPaise);
        ledger.set(t.to, (ledger.get(t.to) as bigint) - t.amountPaise);
      }
      for (const [, net] of ledger) expect(net).toBe(0n);
    }
  });
});

describe("netBalances", () => {
  it("nets what you put in against what you were charged", () => {
    expect(
      netBalances([
        { memberId: "hakkan", paidPaise: p(200_000n), owedPaise: p(80_000n) },
        { memberId: "jj", paidPaise: p(0n), owedPaise: p(75_000n) },
        { memberId: "suman", paidPaise: p(0n), owedPaise: p(45_000n) },
      ]),
    ).toEqual([
      { memberId: "hakkan", netPaise: 120_000n },
      { memberId: "jj", netPaise: -75_000n },
      { memberId: "suman", netPaise: -45_000n },
    ]);
  });

  it("feeds straight into settle", () => {
    const balances = netBalances([
      { memberId: "hakkan", paidPaise: p(200_000n), owedPaise: p(80_000n) },
      { memberId: "jj", paidPaise: p(0n), owedPaise: p(75_000n) },
      { memberId: "suman", paidPaise: p(0n), owedPaise: p(45_000n) },
    ]);
    expect(settle(balances)).toHaveLength(2);
  });
});
