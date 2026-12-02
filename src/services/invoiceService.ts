import crypto from "node:crypto";
import { prisma } from "./prisma.js";
import { formatMinor, parseMoney, sumLineAmounts } from "../ledger/money.js";
import { HttpError } from "../middleware/errorHandler.js";
import { moneyJson, postJournal } from "./ledgerService.js";

export interface InvoiceLineInput {
  description: string;
  quantity: string | number;
  unitAmount: string | number;
}

function normalizeLines(lines: InvoiceLineInput[]) {
  if (!lines.length) throw new HttpError(400, "Invoice needs at least one line");
  return lines.map((line) => {
    const description = line.description.trim();
    if (!description) throw new HttpError(400, "Invoice line description is required");
    const quantityMilli = parseMoney(line.quantity, 3);
    if (quantityMilli <= 0n || quantityMilli > BigInt(2_147_483_647)) {
      throw new HttpError(400, "Quantity is out of range");
    }
    const unitAmountMinor = parseMoney(line.unitAmount);
    if (unitAmountMinor < 0n) throw new HttpError(400, "Unit amount cannot be negative");
    return {
      description,
      quantityMilli: Number(quantityMilli),
      unitAmountMinor
    };
  });
}

function totalOf(
  lines: Array<{ quantityMilli: number; unitAmountMinor: bigint }>
) {
  return sumLineAmounts(
    lines.map((line) => ({
      quantityMilli: BigInt(line.quantityMilli),
      unitAmountMinor: line.unitAmountMinor
    }))
  );
}

export function serializeInvoice(invoice: {
  id: string;
  number: string;
  customerName: string;
  status: string;
  currency: string;
  issuedOn: Date | null;
  dueOn: Date | null;
  memo: string | null;
  lines: Array<{
    id: string;
    description: string;
    quantityMilli: number;
    unitAmountMinor: bigint;
  }>;
}) {
  const totalMinor = totalOf(invoice.lines);
  return {
    id: invoice.id,
    number: invoice.number,
    customerName: invoice.customerName,
    status: invoice.status,
    currency: invoice.currency,
    issuedOn: invoice.issuedOn?.toISOString() ?? null,
    dueOn: invoice.dueOn?.toISOString() ?? null,
    memo: invoice.memo,
    total: moneyJson(totalMinor),
    lines: invoice.lines.map((line) => ({
      id: line.id,
      description: line.description,
      quantity: formatMinor(BigInt(line.quantityMilli), 3),
      unitAmount: moneyJson(line.unitAmountMinor),
      amount: moneyJson(
        sumLineAmounts([
          { quantityMilli: BigInt(line.quantityMilli), unitAmountMinor: line.unitAmountMinor }
        ])
      )
    }))
  };
}

export async function createInvoice(input: {
  customerName: string;
  currency?: string;
  dueOn?: Date;
  memo?: string;
  number?: string;
  lines: InvoiceLineInput[];
}) {
  const currency = (input.currency ?? "USD").toUpperCase();
  if (currency !== "USD") throw new HttpError(400, "Invoices are posted in USD");
  const lines = normalizeLines(input.lines);
  const number = input.number?.trim() || `INV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  try {
    return await prisma.invoice.create({
      data: {
        number,
        customerName: input.customerName.trim(),
        currency,
        dueOn: input.dueOn,
        memo: input.memo,
        lines: { create: lines }
      },
      include: { lines: true }
    });
  } catch (err) {
    if (typeof err === "object" && err && "code" in err && (err as { code?: string }).code === "P2002") {
      throw new HttpError(409, "Invoice number already exists", "INVOICE_EXISTS");
    }
    throw err;
  }
}

async function accountOfType(id: string, type: "ASSET" | "INCOME" | "LIABILITY" | "EQUITY" | "EXPENSE", label: string) {
  const account = await prisma.ledgerAccount.findUnique({ where: { id } });
  if (!account || !account.active) throw new HttpError(400, `${label} account was not found`);
  if (account.type !== type) throw new HttpError(400, `${label} account must be ${type}`);
  if (account.currency !== "USD") throw new HttpError(400, `${label} account must be USD`);
  return account;
}

export async function issueInvoice(
  id: string,
  input: { receivableAccountId: string; incomeAccountId: string; createdById?: string }
) {
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: { lines: true } });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  if (invoice.status !== "DRAFT") throw new HttpError(409, "Only draft invoices can be issued");
  const total = totalOf(invoice.lines);
  if (total <= 0n) throw new HttpError(400, "Invoice total must be greater than zero");
  await accountOfType(input.receivableAccountId, "ASSET", "Accounts receivable");
  await accountOfType(input.incomeAccountId, "INCOME", "Income");
  const entry = await postJournal({
    memo: `Invoice ${invoice.number} issued`,
    reference: invoice.number,
    createdById: input.createdById,
    lines: [
      { accountId: input.receivableAccountId, debit: formatMinor(total) },
      { accountId: input.incomeAccountId, credit: formatMinor(total) }
    ]
  });
  return prisma.invoice.update({
    where: { id },
    data: { status: "SENT", issuedOn: new Date(), issueJournalId: entry.id },
    include: { lines: true }
  });
}

export async function payInvoice(
  id: string,
  input: { cashAccountId: string; createdById?: string }
) {
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: { lines: true } });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  if (invoice.status !== "SENT" || !invoice.issueJournalId) {
    throw new HttpError(409, "Only issued invoices can be marked paid");
  }
  const total = totalOf(invoice.lines);
  const cash = await accountOfType(input.cashAccountId, "ASSET", "Cash");
  const issue = await prisma.journalLine.findFirst({
    where: { entryId: invoice.issueJournalId, debitMinor: { gt: 0 } }
  });
  if (!issue) throw new HttpError(500, "Issued invoice is missing its receivable posting");
  const entry = await postJournal({
    memo: `Invoice ${invoice.number} paid`,
    reference: `${invoice.number}-PAY`,
    createdById: input.createdById,
    lines: [
      { accountId: cash.id, debit: formatMinor(total) },
      { accountId: issue.accountId, credit: formatMinor(total) }
    ]
  });
  return prisma.invoice.update({
    where: { id },
    data: { status: "PAID", paymentJournalId: entry.id },
    include: { lines: true }
  });
}

export async function voidInvoice(id: string, createdById?: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: { lines: true } });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  if (invoice.status === "VOID") {
    return prisma.invoice.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  }
  if (invoice.status === "PAID") {
    throw new HttpError(409, "Paid invoices cannot be voided from this screen; post a reversing journal");
  }
  if (invoice.status === "SENT" && invoice.issueJournalId) {
    const lines = await prisma.journalLine.findMany({ where: { entryId: invoice.issueJournalId } });
    await postJournal({
      memo: `Void invoice ${invoice.number}`,
      reference: `${invoice.number}-VOID`,
      createdById,
      lines: lines.map((line) => ({
        accountId: line.accountId,
        debit: line.creditMinor > 0n ? formatMinor(line.creditMinor) : undefined,
        credit: line.debitMinor > 0n ? formatMinor(line.debitMinor) : undefined
      }))
    });
  }
  return prisma.invoice.update({
    where: { id },
    data: { status: "VOID" },
    include: { lines: true }
  });
}

export async function getInvoice(id: string) {
  const invoice = await prisma.invoice.findUnique({ where: { id }, include: { lines: true } });
  if (!invoice) throw new HttpError(404, "Invoice not found");
  return invoice;
}

export async function listInvoices() {
  return prisma.invoice.findMany({ orderBy: { createdAt: "desc" }, include: { lines: true }, take: 100 });
}
