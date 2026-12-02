import { Prisma, type LedgerAccountType } from "@prisma/client";
import { prisma } from "./prisma.js";
import { assertBalanced, type JournalLineDraft } from "../ledger/doubleEntry.js";
import { formatMinor, parseMoney } from "../ledger/money.js";
import {
  balanceSheet,
  profitAndLoss,
  trialBalance,
  type AccountActivity
} from "../ledger/reports.js";
import { HttpError } from "../middleware/errorHandler.js";

const ACCOUNT_TYPES: LedgerAccountType[] = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];

export function isLedgerAccountType(value: string): value is LedgerAccountType {
  return (ACCOUNT_TYPES as string[]).includes(value);
}

export function moneyJson(minor: bigint) {
  return { minor: minor.toString(), amount: formatMinor(minor) };
}

export async function createLedgerAccount(input: {
  code: string;
  name: string;
  type: LedgerAccountType;
  currency?: string;
  categoryId?: string | null;
}) {
  const currency = (input.currency ?? "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, "Currency must be a 3-letter code");
  if (currency !== "USD") {
    throw new HttpError(400, "The books currently post in USD (2 decimal places)");
  }
  try {
    return await prisma.ledgerAccount.create({
      data: {
        code: input.code.trim(),
        name: input.name.trim(),
        type: input.type,
        currency,
        categoryId: input.categoryId ?? null
      }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "Account code already exists", "ACCOUNT_EXISTS");
    }
    throw err;
  }
}

export async function listLedgerAccounts() {
  return prisma.ledgerAccount.findMany({
    orderBy: { code: "asc" },
    include: { category: true }
  });
}

export async function createCategory(input: { name: string; type: LedgerAccountType }) {
  try {
    return await prisma.category.create({
      data: { name: input.name.trim(), type: input.type }
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new HttpError(409, "Category already exists", "CATEGORY_EXISTS");
    }
    throw err;
  }
}

export async function listCategories() {
  return prisma.category.findMany({ orderBy: { name: "asc" } });
}

export interface JournalLineInput {
  accountId: string;
  debit?: string;
  credit?: string;
  memo?: string;
}

export async function postJournal(input: {
  memo?: string;
  reference?: string;
  postedAt?: Date;
  createdById?: string;
  lines: JournalLineInput[];
}) {
  const drafts: JournalLineDraft[] = input.lines.map((line) => ({
    accountId: line.accountId,
    debitMinor: line.debit != null && line.debit !== "" ? parseMoney(line.debit) : 0n,
    creditMinor: line.credit != null && line.credit !== "" ? parseMoney(line.credit) : 0n
  }));
  assertBalanced(drafts);

  const ids = [...new Set(drafts.map((line) => line.accountId))];
  const accounts = await prisma.ledgerAccount.findMany({ where: { id: { in: ids } } });
  if (accounts.length !== ids.length) {
    throw new HttpError(400, "One or more ledger accounts do not exist", "ACCOUNT_NOT_FOUND");
  }
  const inactive = accounts.find((account) => !account.active);
  if (inactive) throw new HttpError(400, `Account ${inactive.code} is inactive`);
  if (new Set(accounts.map((account) => account.currency)).size !== 1) {
    throw new HttpError(400, "Journal lines must use one currency");
  }

  return prisma.journalEntry.create({
    data: {
      memo: input.memo,
      reference: input.reference,
      postedAt: input.postedAt,
      createdById: input.createdById,
      lines: {
        create: drafts.map((line, index) => ({
          accountId: line.accountId,
          debitMinor: line.debitMinor,
          creditMinor: line.creditMinor,
          memo: input.lines[index]?.memo
        }))
      }
    },
    include: { lines: true }
  });
}

export function serializeJournal(entry: {
  id: string;
  memo: string | null;
  reference: string | null;
  postedAt: Date;
  lines: Array<{ id: string; accountId: string; debitMinor: bigint; creditMinor: bigint; memo: string | null }>;
}) {
  return {
    id: entry.id,
    memo: entry.memo,
    reference: entry.reference,
    postedAt: entry.postedAt.toISOString(),
    lines: entry.lines.map((line) => ({
      id: line.id,
      accountId: line.accountId,
      memo: line.memo,
      debit: moneyJson(line.debitMinor),
      credit: moneyJson(line.creditMinor)
    }))
  };
}

export async function accountActivity(range?: { from?: Date; to?: Date }): Promise<AccountActivity[]> {
  const accounts = await prisma.ledgerAccount.findMany({ orderBy: { code: "asc" } });
  const postedAt =
    range?.from || range?.to
      ? { gte: range?.from, lte: range?.to }
      : undefined;
  const lines = await prisma.journalLine.findMany({
    where: postedAt ? { entry: { postedAt } } : undefined,
    select: { accountId: true, debitMinor: true, creditMinor: true }
  });
  const totals = new Map<string, { debit: bigint; credit: bigint }>();
  for (const line of lines) {
    const current = totals.get(line.accountId) ?? { debit: 0n, credit: 0n };
    current.debit += line.debitMinor;
    current.credit += line.creditMinor;
    totals.set(line.accountId, current);
  }
  return accounts.map((account) => {
    const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
    return {
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      debitMinor: total.debit,
      creditMinor: total.credit
    };
  });
}

export async function reports(range?: { from?: Date; to?: Date }) {
  const rows = await accountActivity(range);
  const trial = trialBalance(rows);
  const pnl = profitAndLoss(rows);
  const sheet = balanceSheet(rows);
  return {
    trialBalance: {
      balanced: trial.balanced,
      debit: moneyJson(trial.debitMinor),
      credit: moneyJson(trial.creditMinor),
      accounts: trial.accounts.map((row) => ({
        accountId: row.accountId,
        code: row.code,
        name: row.name,
        type: row.type,
        debit: moneyJson(row.debitBalanceMinor),
        credit: moneyJson(row.creditBalanceMinor)
      }))
    },
    profitAndLoss: {
      income: moneyJson(pnl.incomeMinor),
      expenses: moneyJson(pnl.expenseMinor),
      netIncome: moneyJson(pnl.netIncomeMinor)
    },
    balanceSheet: {
      balanced: sheet.balanced,
      assets: moneyJson(sheet.assetsMinor),
      liabilities: moneyJson(sheet.liabilitiesMinor),
      equity: moneyJson(sheet.equityMinor),
      netIncome: moneyJson(sheet.netIncomeMinor),
      liabilitiesAndEquity: moneyJson(sheet.liabilitiesAndEquityMinor)
    }
  };
}

export async function listJournals(limit = 50) {
  return prisma.journalEntry.findMany({
    orderBy: { postedAt: "desc" },
    take: limit,
    include: { lines: true }
  });
}
