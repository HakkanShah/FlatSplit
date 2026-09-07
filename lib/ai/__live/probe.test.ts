import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseUtterance, type ParseContext } from "@/lib/ai/parse";

for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  if (!line.includes("=") || line.trim().startsWith("#")) continue;
  const i = line.indexOf("=");
  process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

const context: ParseContext = {
  memberNames: ["Hakkan", "Suman", "JJ"],
  menuItemNames: ["roti", "chana", "veg rice", "egg rice", "fish", "tadka"],
  vendorNames: ["Paripati"],
  today: "2026-09-08",
  speakerName: "Hakkan",
};

const SENTENCE =
  "aaj raat Paripati se 13 roti aur 1½ plate chana mangaya jisme 4 roti Suman, 4 roti JJ aur 5 roti Hakkan ne khaya aur sabne ½ plate karke chana";

describe("live providers", () => {
  it("gemini parses the brief's sentence", async () => {
    const r = await parseUtterance(SENTENCE, context);
    console.log("\n=== GEMINI ===");
    console.log(JSON.stringify(r, null, 2).slice(0, 1800));
    expect(r.ok).toBe(true);
  }, 90_000);

  it("groq fallback parses it too", async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const r = await parseUtterance(SENTENCE, context);
      console.log("\n=== GROQ FALLBACK ===");
      console.log(JSON.stringify(r, null, 2).slice(0, 1800));
      expect(r.ok).toBe(true);
    } finally {
      process.env.GEMINI_API_KEY = saved;
    }
  }, 90_000);
});
