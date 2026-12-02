export type LedgerAccountType = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
export type NormalSide = "DEBIT" | "CREDIT";

export function normalSideFor(type: LedgerAccountType): NormalSide {
  return type === "ASSET" || type === "EXPENSE" ? "DEBIT" : "CREDIT";
}

/** Positive means the account is on its normal side. */
export function signedBalance(debitMinor: bigint, creditMinor: bigint, normal: NormalSide): bigint {
  return normal === "DEBIT" ? debitMinor - creditMinor : creditMinor - debitMinor;
}

export interface AccountActivity {
  accountId: string;
  code: string;
  name: string;
  type: LedgerAccountType;
  debitMinor: bigint;
  creditMinor: bigint;
}

export interface TrialRow extends AccountActivity {
  signedMinor: bigint;
  debitBalanceMinor: bigint;
  creditBalanceMinor: bigint;
}

export function trialBalance(rows: AccountActivity[]) {
  let debitMinor = 0n;
  let creditMinor = 0n;
  const accounts: TrialRow[] = rows.map((row) => {
    const normal = normalSideFor(row.type);
    const signedMinor = signedBalance(row.debitMinor, row.creditMinor, normal);
    let debitBalanceMinor = 0n;
    let creditBalanceMinor = 0n;
    if (signedMinor > 0n) {
      if (normal === "DEBIT") debitBalanceMinor = signedMinor;
      else creditBalanceMinor = signedMinor;
    } else if (signedMinor < 0n) {
      const absolute = -signedMinor;
      if (normal === "DEBIT") creditBalanceMinor = absolute;
      else debitBalanceMinor = absolute;
    }
    debitMinor += debitBalanceMinor;
    creditMinor += creditBalanceMinor;
    return { ...row, signedMinor, debitBalanceMinor, creditBalanceMinor };
  });
  return { accounts, debitMinor, creditMinor, balanced: debitMinor === creditMinor };
}

export function profitAndLoss(rows: AccountActivity[]) {
  let incomeMinor = 0n;
  let expenseMinor = 0n;
  for (const row of rows) {
    const signed = signedBalance(row.debitMinor, row.creditMinor, normalSideFor(row.type));
    if (row.type === "INCOME") incomeMinor += signed;
    else if (row.type === "EXPENSE") expenseMinor += signed;
  }
  return { incomeMinor, expenseMinor, netIncomeMinor: incomeMinor - expenseMinor };
}

/**
 * Assets = liabilities + equity + current earnings.
 * Income and expense are not closed into equity; earnings are included explicitly.
 */
export function balanceSheet(rows: AccountActivity[]) {
  let assetsMinor = 0n;
  let liabilitiesMinor = 0n;
  let equityMinor = 0n;
  const earnings = profitAndLoss(rows);
  for (const row of rows) {
    const signed = signedBalance(row.debitMinor, row.creditMinor, normalSideFor(row.type));
    if (row.type === "ASSET") assetsMinor += signed;
    else if (row.type === "LIABILITY") liabilitiesMinor += signed;
    else if (row.type === "EQUITY") equityMinor += signed;
  }
  const equityWithEarningsMinor = equityMinor + earnings.netIncomeMinor;
  const liabilitiesAndEquityMinor = liabilitiesMinor + equityWithEarningsMinor;
  return {
    assetsMinor,
    liabilitiesMinor,
    equityMinor,
    netIncomeMinor: earnings.netIncomeMinor,
    equityWithEarningsMinor,
    liabilitiesAndEquityMinor,
    balanced: assetsMinor === liabilitiesAndEquityMinor
  };
}
