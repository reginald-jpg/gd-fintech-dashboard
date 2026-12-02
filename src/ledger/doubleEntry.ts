import { MoneyError } from "./money.js";

export class UnbalancedJournalError extends Error {
  readonly debitMinor: bigint;
  readonly creditMinor: bigint;

  constructor(message: string, debitMinor: bigint, creditMinor: bigint) {
    super(message);
    this.name = "UnbalancedJournalError";
    this.debitMinor = debitMinor;
    this.creditMinor = creditMinor;
  }
}

export interface JournalLineDraft {
  accountId: string;
  debitMinor: bigint;
  creditMinor: bigint;
}

/** Reject any journal whose debits do not equal credits, in minor units. */
export function assertBalanced(lines: JournalLineDraft[]): { debitMinor: bigint; creditMinor: bigint } {
  if (lines.length < 2) {
    throw new UnbalancedJournalError("A journal entry needs at least two lines", 0n, 0n);
  }

  let debitMinor = 0n;
  let creditMinor = 0n;
  for (const line of lines) {
    if (line.debitMinor < 0n || line.creditMinor < 0n) {
      throw new MoneyError("Debit and credit amounts cannot be negative");
    }
    const isDebit = line.debitMinor > 0n;
    const isCredit = line.creditMinor > 0n;
    if (isDebit === isCredit) {
      throw new MoneyError("Each line must be either a debit or a credit");
    }
    debitMinor += line.debitMinor;
    creditMinor += line.creditMinor;
  }

  if (debitMinor !== creditMinor) {
    throw new UnbalancedJournalError(
      `Journal is out of balance by ${formatDelta(debitMinor, creditMinor)} minor units`,
      debitMinor,
      creditMinor
    );
  }
  if (debitMinor === 0n) {
    throw new UnbalancedJournalError("Journal total must be greater than zero", debitMinor, creditMinor);
  }
  return { debitMinor, creditMinor };
}

function formatDelta(debitMinor: bigint, creditMinor: bigint): string {
  const delta = debitMinor > creditMinor ? debitMinor - creditMinor : creditMinor - debitMinor;
  return delta.toString();
}
