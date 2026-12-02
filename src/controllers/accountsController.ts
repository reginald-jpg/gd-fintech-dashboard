import type { Request, Response } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/errorHandler.js";
import { createRegisterAccount, listRegisterAccounts, postRegisterTransaction } from "../services/accountService.js";

export async function getAccounts(req: Request, res: Response) {
  if (!req.authUser) throw new HttpError(401, "Authentication required", "AUTH_REQUIRED");
  res.json({ accounts: await listRegisterAccounts(req.authUser.id) });
}

export async function postAccount(req: Request, res: Response) {
  if (!req.authUser) throw new HttpError(401, "Authentication required", "AUTH_REQUIRED");
  const body = z
    .object({
      type: z.enum(["CHECKING", "SAVINGS"]).optional(),
      currency: z.string().length(3).optional()
    })
    .parse(req.body ?? {});
  const account = await createRegisterAccount(req.authUser.id, body);
  res.status(201).json({
    account: {
      id: account.id,
      type: account.type,
      currency: account.currency,
      balance: "0.00"
    }
  });
}

export async function postAccountTransaction(req: Request, res: Response) {
  if (!req.authUser) throw new HttpError(401, "Authentication required", "AUTH_REQUIRED");
  const body = z
    .object({
      amount: z.union([z.string(), z.number()]),
      type: z.enum(["DEBIT", "CREDIT"]),
      description: z.string().max(200).optional(),
      externalId: z.string().min(1).max(80).optional()
    })
    .parse(req.body);
  const result = await postRegisterTransaction(req.authUser.id, String(req.params.id), body);
  res.status(201).json(result);
}
