import type { Request, Response } from "express";
import { z } from "zod";
import {
  bankStatus,
  categorizeBankTransaction,
  createLinkToken,
  disconnectBank,
  exchangePublicToken,
  listBankTransactions,
  listConnections,
  syncBankConnection
} from "../services/bankLinkService.js";
import { HttpError } from "../middleware/errorHandler.js";

export async function getBankStatus(_req: Request, res: Response) {
  res.json(bankStatus());
}

export async function postLinkToken(req: Request, res: Response) {
  if (!req.authUser) throw new HttpError(401, "Authentication required", "AUTH_REQUIRED");
  res.json(await createLinkToken(req.authUser.id));
}

export async function postExchangeToken(req: Request, res: Response) {
  const body = z
    .object({
      publicToken: z.string().min(1),
      ledgerAccountId: z.string().min(1)
    })
    .parse(req.body);
  res.json({ connection: await exchangePublicToken(body) });
}

export async function getConnections(_req: Request, res: Response) {
  res.json({ connections: await listConnections() });
}

export async function postSync(req: Request, res: Response) {
  res.json(await syncBankConnection(String(req.params.id)));
}

export async function deleteConnection(req: Request, res: Response) {
  res.json(await disconnectBank(String(req.params.id)));
}

export async function getBankTransactions(req: Request, res: Response) {
  const connectionId = z.string().min(1).optional().parse(req.query.connectionId);
  res.json({ transactions: await listBankTransactions(connectionId) });
}

export async function postCategorize(req: Request, res: Response) {
  const body = z.object({ offsetAccountId: z.string().min(1) }).parse(req.body);
  res.json(await categorizeBankTransaction(String(req.params.id), body.offsetAccountId, req.authUser?.id));
}
