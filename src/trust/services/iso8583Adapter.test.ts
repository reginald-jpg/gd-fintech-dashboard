import { describe, expect, it } from "vitest";
import { normalizeIso8583 } from "./iso8583Adapter.js";

describe("ISO 8583 amounts", () => {
  it("turns minor units into an exact decimal string", () => {
    const normalized = normalizeIso8583({
      mti: "0100",
      panMasked: "411111******1111",
      amountMinor: 101,
      currencyCode: "USD",
      stan: "123456"
    });
    expect(normalized.amountMinor).toBe(101);
    expect(normalized.amount).toBe("1.01");
    expect(String(normalized.amount)).not.toContain("e");
  });
});
