import type { Request, Response } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/errorHandler.js";
import { formatMinor, parseMoney } from "../ledger/money.js";
import {
  createCategory,
  createLedgerAccount,
  isLedgerAccountType,
  listCategories,
  listJournals,
  listLedgerAccounts,
  postJournal,
  reports,
  serializeJournal
} from "../services/ledgerService.js";

const AccountBody = z.object({
  code: z.string().min(1).max(20),
  name: z.string().min(1).max(120),
  type: z.string(),
  currency: z.string().length(3).optional(),
  categoryId: z.string().min(1).nullable().optional()
});

const CategoryBody = z.object({
  name: z.string().min(1).max(80),
  type: z.string()
});

const Amount = z.union([z.string(), z.number()]);

const JournalBody = z.object({
  memo: z.string().max(500).optional(),
  reference: z.string().max(80).optional(),
  postedAt: z.string().datetime().optional(),
  lines: z
    .array(
      z.object({
        accountId: z.string().min(1),
        debit: Amount.optional(),
        credit: Amount.optional(),
        memo: z.string().max(200).optional()
      })
    )
    .min(2)
});

function amountString(value: string | number | undefined): string | undefined {
  if (value == null || value === "") return undefined;
  return formatMinor(parseMoney(value));
}

function accountType(value: string) {
  const type = value.toUpperCase();
  if (!isLedgerAccountType(type)) throw new HttpError(400, "Unknown account type");
  return type;
}

export async function postLedgerAccount(req: Request, res: Response) {
  const body = AccountBody.parse(req.body);
  const account = await createLedgerAccount({
    code: body.code,
    name: body.name,
    type: accountType(body.type),
    currency: body.currency,
    categoryId: body.categoryId
  });
  res.status(201).json({ account });
}

export async function getLedgerAccounts(_req: Request, res: Response) {
  res.json({ accounts: await listLedgerAccounts() });
}

export async function postCategory(req: Request, res: Response) {
  const body = CategoryBody.parse(req.body);
  const category = await createCategory({ name: body.name, type: accountType(body.type) });
  res.status(201).json({ category });
}

export async function getCategories(_req: Request, res: Response) {
  res.json({ categories: await listCategories() });
}

export async function postJournalEntry(req: Request, res: Response) {
  const body = JournalBody.parse(req.body);
  const entry = await postJournal({
    memo: body.memo,
    reference: body.reference,
    postedAt: body.postedAt ? new Date(body.postedAt) : undefined,
    createdById: req.authUser?.id,
    lines: body.lines.map((line) => ({
      accountId: line.accountId,
      debit: amountString(line.debit),
      credit: amountString(line.credit),
      memo: line.memo
    }))
  });
  res.status(201).json({ entry: serializeJournal(entry) });
}

export async function getJournals(req: Request, res: Response) {
  const limit = z.coerce.number().int().min(1).max(100).optional().parse(req.query.limit) ?? 50;
  const entries = await listJournals(limit);
  res.json({ entries: entries.map(serializeJournal) });
}

export async function getReports(req: Request, res: Response) {
  const from = z.string().datetime().optional().parse(req.query.from);
  const to = z.string().datetime().optional().parse(req.query.to);
  res.json(
    await reports({
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined
    })
  );
}
