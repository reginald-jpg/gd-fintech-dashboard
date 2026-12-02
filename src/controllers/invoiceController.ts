import type { Request, Response } from "express";
import { z } from "zod";
import {
  createInvoice,
  getInvoice,
  issueInvoice,
  listInvoices,
  payInvoice,
  serializeInvoice,
  voidInvoice
} from "../services/invoiceService.js";

const Line = z.object({
  description: z.string().min(1),
  quantity: z.union([z.string(), z.number()]),
  unitAmount: z.union([z.string(), z.number()])
});

const CreateBody = z.object({
  customerName: z.string().min(1).max(200),
  currency: z.string().length(3).optional(),
  dueOn: z.string().datetime().optional(),
  memo: z.string().max(500).optional(),
  number: z.string().min(1).max(40).optional(),
  lines: z.array(Line).min(1)
});

export async function postInvoice(req: Request, res: Response) {
  const body = CreateBody.parse(req.body);
  const invoice = await createInvoice({
    customerName: body.customerName,
    currency: body.currency,
    dueOn: body.dueOn ? new Date(body.dueOn) : undefined,
    memo: body.memo,
    number: body.number,
    lines: body.lines
  });
  res.status(201).json({ invoice: serializeInvoice(invoice) });
}

export async function getInvoices(_req: Request, res: Response) {
  const invoices = await listInvoices();
  res.json({ invoices: invoices.map(serializeInvoice) });
}

export async function getInvoiceById(req: Request, res: Response) {
  const invoice = await getInvoice(String(req.params.id));
  res.json({ invoice: serializeInvoice(invoice) });
}

export async function postIssueInvoice(req: Request, res: Response) {
  const body = z
    .object({
      receivableAccountId: z.string().min(1),
      incomeAccountId: z.string().min(1)
    })
    .parse(req.body);
  const invoice = await issueInvoice(String(req.params.id), { ...body, createdById: req.authUser?.id });
  res.json({ invoice: serializeInvoice(invoice) });
}

export async function postPayInvoice(req: Request, res: Response) {
  const body = z.object({ cashAccountId: z.string().min(1) }).parse(req.body);
  const invoice = await payInvoice(String(req.params.id), { ...body, createdById: req.authUser?.id });
  res.json({ invoice: serializeInvoice(invoice) });
}

export async function postVoidInvoice(req: Request, res: Response) {
  const invoice = await voidInvoice(String(req.params.id), req.authUser?.id);
  res.json({ invoice: serializeInvoice(invoice) });
}
