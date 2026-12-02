import { describe, expect, it } from "vitest";
import {
  addMinor,
  formatMinor,
  lineAmountMinor,
  parseMoney,
  parseMoneyToMinor,
  sumLineAmounts
} from "./money.js";

describe("money", () => {
  it("adds 0.10 and 0.20 as 0.30 without binary float error", () => {
    const sum = addMinor(parseMoney("0.10"), parseMoney("0.20"));
    expect(sum).toBe(30n);
    expect(formatMinor(sum)).toBe("0.30");
    expect(addMinor(parseMoney(0.1), parseMoney(0.2))).toBe(30n);
  });

  it("rounds half away from zero at the cent", () => {
    expect(parseMoneyToMinor("1.005")).toBe(101n);
    expect(parseMoneyToMinor("1.004")).toBe(100n);
    expect(parseMoneyToMinor("-1.005")).toBe(-101n);
    expect(formatMinor(-101n)).toBe("-1.01");
  });

  it("keeps large totals exact", () => {
    const a = parseMoneyToMinor("9007199254740.99");
    const b = parseMoneyToMinor("0.01");
    expect(formatMinor(a + b)).toBe("9007199254741.00");
  });

  it("prices invoice lines in integer thousandths", () => {
    const total = lineAmountMinor(parseMoney("1.5", 3), parseMoney("10.00"));
    expect(total).toBe(1500n);
    expect(formatMinor(total)).toBe("15.00");
    expect(
      sumLineAmounts([
        { quantityMilli: 1500n, unitAmountMinor: 1000n },
        { quantityMilli: 500n, unitAmountMinor: 1n }
      ])
    ).toBe(1501n);
  });

  it("rejects amounts that are not decimal", () => {
    expect(() => parseMoneyToMinor("10.00 USD")).toThrow(/Invalid amount/);
    expect(() => parseMoneyToMinor("1e2")).toThrow(/Invalid amount/);
  });
});
