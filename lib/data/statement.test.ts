import { describe, expect, it } from "vitest";
import { sanitiseForSpreadsheet } from "./statement";

/**
 * CSV export hardening.
 *
 * The month statement is exported and opened in Excel or Sheets, and several
 * of its cells are free text a flatmate typed: display names, bill labels,
 * notes. A cell that begins with a formula character executes on whoever opens
 * the file.
 */
describe("sanitiseForSpreadsheet", () => {
  it("leaves ordinary text alone", () => {
    for (const value of ["Hakkan", "August electricity", "Rs 45", "roti x13", ""]) {
      expect(sanitiseForSpreadsheet(value)).toBe(value);
    }
  });

  it("defuses every formula-leading character", () => {
    // Quoting alone does not save us: several importers strip the quotes and
    // then evaluate what is left.
    expect(sanitiseForSpreadsheet("=HYPERLINK(\"http://evil\",\"click\")")).toBe(
      "'=HYPERLINK(\"http://evil\",\"click\")",
    );
    expect(sanitiseForSpreadsheet("+1+1")).toBe("'+1+1");
    expect(sanitiseForSpreadsheet("-1+1")).toBe("'-1+1");
    expect(sanitiseForSpreadsheet("@SUM(A1:A9)")).toBe("'@SUM(A1:A9)");
    expect(sanitiseForSpreadsheet("\t=1+1")).toBe("'\t=1+1");
    expect(sanitiseForSpreadsheet("\r=1+1")).toBe("'\r=1+1");
  });

  it("only touches the first character", () => {
    // A minus inside a label is just a minus.
    expect(sanitiseForSpreadsheet("Wifi 1-15 Aug")).toBe("Wifi 1-15 Aug");
    expect(sanitiseForSpreadsheet("a=b")).toBe("a=b");
  });

  it("is idempotent enough to survive a double pass", () => {
    const once = sanitiseForSpreadsheet("=1+1");
    expect(sanitiseForSpreadsheet(once)).toBe(once);
  });
});
