import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { createApp } from "../app.js";
import { prisma } from "../services/prisma.js";
import { hashPassword } from "../services/password.js";

const describeDb = process.env.DATABASE_URL ? describe : describe.skip;

describeDb("company books", () => {
  let server: Server;
  let base = "";
  let token = "";
  let userId = "";
  const stamp = Date.now().toString(36);
  const email = `books-${stamp}@example.com`;
  const password = "correct-horse-battery";
  const createdAccountIds: string[] = [];
  const createdEntryIds: string[] = [];
  let invoiceId = "";

  beforeAll(async () => {
    const app = createApp();
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server has no port");
    base = `http://127.0.0.1:${address.port}`;

    const user = await prisma.user.create({
      data: { email, passwordHash: await hashPassword(password), role: "ADMIN" }
    });
    userId = user.id;
    const login = await fetch(`${base}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "wrong-password-here" })
    });
    expect(login.status).toBe(401);

    const ok = await fetch(`${base}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { token: string };
    token = body.token;
  }, 30_000);

  afterAll(async () => {
    if (invoiceId) {
      await prisma.invoiceLine.deleteMany({ where: { invoiceId } });
      await prisma.invoice.deleteMany({ where: { id: invoiceId } });
    }
    if (createdEntryIds.length) {
      await prisma.journalLine.deleteMany({ where: { entryId: { in: createdEntryIds } } });
      await prisma.journalEntry.deleteMany({ where: { id: { in: createdEntryIds } } });
    }
    if (createdAccountIds.length) {
      await prisma.ledgerAccount.deleteMany({ where: { id: { in: createdAccountIds } } });
    }
    if (userId) {
      await prisma.session.deleteMany({ where: { userId } });
      await prisma.transaction.deleteMany({ where: { userId } });
      await prisma.account.deleteMany({ where: { userId } });
      await prisma.user.deleteMany({ where: { id: userId } });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  function authed(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    return fetch(`${base}${path}`, { ...init, headers });
  }

  it("rejects anonymous journal posts and unbalanced entries", async () => {
    const anonymous = await fetch(`${base}/api/v1/ledger/journals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [] })
    });
    expect(anonymous.status).toBe(401);
  });

  it("posts a balanced journal, an invoice, and a cent-exact register", async () => {
    async function account(code: string, name: string, type: string) {
      const response = await authed("/api/v1/ledger/accounts", {
        method: "POST",
        body: JSON.stringify({ code, name, type })
      });
      expect(response.status).toBe(201);
      const body = (await response.json()) as { account: { id: string } };
      createdAccountIds.push(body.account.id);
      return body.account.id;
    }

    const cash = await account(`C${stamp}`.slice(0, 20), "Test cash", "ASSET");
    const equity = await account(`E${stamp}`.slice(0, 20), "Test equity", "EQUITY");
    const income = await account(`I${stamp}`.slice(0, 20), "Test income", "INCOME");
    const receivable = await account(`R${stamp}`.slice(0, 20), "Test AR", "ASSET");

    const unbalanced = await authed("/api/v1/ledger/journals", {
      method: "POST",
      body: JSON.stringify({
        memo: "should fail",
        lines: [
          { accountId: cash, debit: "10.00" },
          { accountId: equity, credit: "9.99" }
        ]
      })
    });
    expect(unbalanced.status).toBe(400);

    const opening = await authed("/api/v1/ledger/journals", {
      method: "POST",
      body: JSON.stringify({
        memo: `test-open-${stamp}`,
        lines: [
          { accountId: cash, debit: "0.10" },
          { accountId: equity, credit: "0.10" }
        ]
      })
    });
    expect(opening.status).toBe(201);
    const openingBody = (await opening.json()) as { entry: { id: string } };
    createdEntryIds.push(openingBody.entry.id);

    const invoice = await authed("/api/v1/invoices", {
      method: "POST",
      body: JSON.stringify({
        customerName: "Harbor Clinic",
        lines: [{ description: "Bookkeeping", quantity: "1.5", unitAmount: "10.00" }]
      })
    });
    expect(invoice.status).toBe(201);
    const invoiceBody = (await invoice.json()) as { invoice: { id: string; total: { amount: string } } };
    invoiceId = invoiceBody.invoice.id;
    expect(invoiceBody.invoice.total.amount).toBe("15.00");

    const issued = await authed(`/api/v1/invoices/${invoiceId}/issue`, {
      method: "POST",
      body: JSON.stringify({ receivableAccountId: receivable, incomeAccountId: income })
    });
    expect(issued.status).toBe(200);
    const issuedBody = (await issued.json()) as { invoice: { status: string } };
    expect(issuedBody.invoice.status).toBe("SENT");

    const paid = await authed(`/api/v1/invoices/${invoiceId}/pay`, {
      method: "POST",
      body: JSON.stringify({ cashAccountId: cash })
    });
    expect(paid.status).toBe(200);
    const storedInvoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
    for (const entryId of [storedInvoice?.issueJournalId, storedInvoice?.paymentJournalId]) {
      if (entryId && !createdEntryIds.includes(entryId)) createdEntryIds.push(entryId);
    }

    const reports = await authed("/api/v1/ledger/reports");
    expect(reports.status).toBe(200);
    const reportBody = (await reports.json()) as {
      trialBalance: { balanced: boolean };
      balanceSheet: { balanced: boolean };
    };
    expect(reportBody.trialBalance.balanced).toBe(true);
    expect(reportBody.balanceSheet.balanced).toBe(true);

    const register = await authed("/api/v1/accounts", {
      method: "POST",
      body: JSON.stringify({ type: "CHECKING" })
    });
    expect(register.status).toBe(201);
    const registerBody = (await register.json()) as { account: { id: string } };
    const first = await authed(`/api/v1/accounts/${registerBody.account.id}/transactions`, {
      method: "POST",
      body: JSON.stringify({ amount: "0.10", type: "CREDIT", description: "a" })
    });
    const second = await authed(`/api/v1/accounts/${registerBody.account.id}/transactions`, {
      method: "POST",
      body: JSON.stringify({ amount: "0.20", type: "CREDIT", description: "b" })
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const secondBody = (await second.json()) as { balance: string };
    expect(secondBody.balance).toBe("0.30");

    const bank = await authed("/api/v1/bank/status");
    expect(bank.status).toBe(200);
    const bankBody = (await bank.json()) as { configured: boolean; missing: string[] };
    expect(bankBody.configured).toBe(false);
    expect(bankBody.missing).toEqual(
      expect.arrayContaining(["PLAID_CLIENT_ID", "PLAID_SECRET", "BANK_TOKEN_ENCRYPTION_KEY", "PLAID_ENV"])
    );
    expect(JSON.stringify(bankBody)).not.toMatch(/access-sandbox|secret_value/i);
  });
});
