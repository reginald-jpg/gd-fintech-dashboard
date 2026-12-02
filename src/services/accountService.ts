import { Prisma, type AccountType, type TransactionType } from "@prisma/client";
import { prisma } from "./prisma.js";
import { formatMinor, parseMoney } from "../ledger/money.js";
import { HttpError } from "../middleware/errorHandler.js";

/**
 * Bank-register convention used by the original Account model:
 * a CREDIT increases the balance and a DEBIT decreases it.
 * Amounts are still integer cents; the stored Decimal is only a display cache.
 */
export function applyRegisterDelta(currentMinor: bigint, type: TransactionType, amountMinor: bigint): bigint {
  if (amountMinor <= 0n) throw new HttpError(400, "Amount must be positive");
  return type === "CREDIT" ? currentMinor + amountMinor : currentMinor - amountMinor;
}

export async function createRegisterAccount(
  userId: string,
  input: { type?: AccountType; currency?: string }
) {
  const currency = (input.currency ?? "USD").toUpperCase();
  if (currency !== "USD") throw new HttpError(400, "Register accounts are USD");
  return prisma.account.create({
    data: {
      userId,
      type: input.type ?? "CHECKING",
      currency,
      balance: new Prisma.Decimal("0.0000")
    }
  });
}

export async function listRegisterAccounts(userId: string) {
  const accounts = await prisma.account.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: { transactions: { orderBy: { createdAt: "asc" } } }
  });
  return accounts.map((account) => {
    let minor = 0n;
    for (const txn of account.transactions) {
      if (txn.status !== "POSTED") continue;
      minor = applyRegisterDelta(minor, txn.type, parseMoney(txn.amount.toString()));
    }
    return {
      id: account.id,
      type: account.type,
      currency: account.currency,
      balance: formatMinor(minor),
      storedBalance: account.balance.toString(),
      transactionCount: account.transactions.length
    };
  });
}

export async function postRegisterTransaction(
  userId: string,
  accountId: string,
  input: { amount: string | number; type: TransactionType; description?: string; externalId?: string }
) {
  const amountMinor = parseMoney(input.amount);
  if (amountMinor <= 0n) throw new HttpError(400, "Amount must be positive");

  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Account" WHERE id = ${accountId} AND "userId" = ${userId} FOR UPDATE
    `;
    if (!locked.length) throw new HttpError(404, "Account not found");
    const account = await tx.account.findUniqueOrThrow({ where: { id: accountId } });
    const current = parseMoney(account.balance.toString());
    const next = applyRegisterDelta(current, input.type, amountMinor);
    const transaction = await tx.transaction.create({
      data: {
        userId,
        accountId,
        amount: new Prisma.Decimal(formatMinor(amountMinor)),
        currency: account.currency,
        description: input.description,
        type: input.type,
        status: "POSTED",
        externalId: input.externalId
      }
    });
    const updated = await tx.account.update({
      where: { id: accountId },
      data: { balance: new Prisma.Decimal(formatMinor(next)) }
    });
    return {
      transaction: {
        id: transaction.id,
        amount: formatMinor(amountMinor),
        type: transaction.type,
        description: transaction.description,
        status: transaction.status
      },
      balance: formatMinor(parseMoney(updated.balance.toString()))
    };
  });
}
