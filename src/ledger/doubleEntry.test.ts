import { describe, expect, it } from "vitest";
import { assertBalanced, UnbalancedJournalError } from "./doubleEntry.js";
import { balanceSheet, profitAndLoss, trialBalance, type AccountActivity } from "./reports.js";
import { parseMoneyToMinor } from "./money.js";

describe("double entry", () => {
  it("accepts a balanced journal and rejects an unbalanced one", () => {
    const ok = assertBalanced([
      { accountId: "cash", debitMinor: parseMoneyToMinor("10.00"), creditMinor: 0n },
      { accountId: "equity", debitMinor: 0n, creditMinor: parseMoneyToMinor("10.00") }
    ]);
    expect(ok.debitMinor).toBe(ok.creditMinor);
    expect(ok.debitMinor).toBe(1000n);

    expect(() =>
      assertBalanced([
        { accountId: "cash", debitMinor: 1000n, creditMinor: 0n },
        { accountId: "equity", debitMinor: 0n, creditMinor: 999n }
      ])
    ).toThrow(UnbalancedJournalError);
  });

  it("rejects a line that is both a debit and a credit", () => {
    expect(() =>
      assertBalanced([
        { accountId: "cash", debitMinor: 100n, creditMinor: 100n },
        { accountId: "equity", debitMinor: 0n, creditMinor: 100n }
      ])
    ).toThrow(/either a debit or a credit/);
  });

  it("keeps the trial balance, profit and loss, and balance sheet in agreement", () => {
    const rows: AccountActivity[] = [
      { accountId: "cash", code: "1000", name: "Checking", type: "ASSET", debitMinor: 11_500n, creditMinor: 0n },
      { accountId: "ar", code: "1200", name: "AR", type: "ASSET", debitMinor: 1_500n, creditMinor: 1_500n },
      { accountId: "equity", code: "3000", name: "Equity", type: "EQUITY", debitMinor: 0n, creditMinor: 10_000n },
      { accountId: "income", code: "4000", name: "Revenue", type: "INCOME", debitMinor: 0n, creditMinor: 1_500n },
      { accountId: "expense", code: "6100", name: "Expense", type: "EXPENSE", debitMinor: 0n, creditMinor: 0n }
    ];
    const trial = trialBalance(rows);
    const pnl = profitAndLoss(rows);
    const sheet = balanceSheet(rows);
    expect(trial.balanced).toBe(true);
    expect(trial.debitMinor).toBe(trial.creditMinor);
    expect(pnl.netIncomeMinor).toBe(1500n);
    expect(sheet.balanced).toBe(true);
    expect(sheet.assetsMinor).toBe(11_500n);
    expect(sheet.liabilitiesAndEquityMinor).toBe(11_500n);
  });
});
