import { prisma } from "./prisma.js";
import { bankConfig, type PlaidEnv } from "./bankConfig.js";
import { decryptSecret, encryptSecret, parseJsonDecimals } from "./bankCrypto.js";
import { formatMinor, parseMoney } from "../ledger/money.js";
import { HttpError } from "../middleware/errorHandler.js";
import { postJournal } from "./ledgerService.js";

interface PlaidErrorBody {
  error_message?: string;
  error_code?: string;
}

interface PlaidTransaction {
  transaction_id: string;
  amount: string | number;
  date: string;
  name?: string;
  merchant_name?: string;
  pending?: boolean;
  iso_currency_code?: string | null;
}

interface PlaidSyncPage extends PlaidErrorBody {
  added?: PlaidTransaction[];
  modified?: PlaidTransaction[];
  removed?: Array<{ transaction_id: string }>;
  next_cursor?: string;
  has_more?: boolean;
}

export function bankStatus() {
  const cfg = bankConfig();
  return {
    provider: cfg.provider,
    environment: cfg.env,
    configured: cfg.configured,
    missing: cfg.missing,
    products: ["transactions"],
    countryCodes: ["US"]
  };
}

async function plaidPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const cfg = bankConfig();
  if (!cfg.configured || !cfg.clientId || !cfg.secret || !cfg.encryptionKey) {
    throw new HttpError(
      503,
      `Bank linking is not configured. Set: ${cfg.missing.join(", ")}`,
      "BANK_NOT_CONFIGURED"
    );
  }
  const response = await fetch(`${cfg.host}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, client_id: cfg.clientId, secret: cfg.secret }),
    signal: AbortSignal.timeout(15_000)
  });
  const text = await response.text();
  const json = (text ? parseJsonDecimals(text) : {}) as PlaidErrorBody;
  if (!response.ok) {
    throw new HttpError(502, json.error_message || "Bank provider request failed", json.error_code || "PLAID_ERROR");
  }
  return json as T;
}

export async function createLinkToken(userId: string) {
  const data = await plaidPost<{ link_token?: string; expiration?: string }>("/link/token/create", {
    client_name: "GD Business Solutions",
    language: "en",
    country_codes: ["US"],
    user: { client_user_id: userId },
    products: ["transactions"]
  });
  if (!data.link_token) throw new HttpError(502, "Bank provider did not return a link token", "PLAID_ERROR");
  return { linkToken: data.link_token, expiration: data.expiration ?? null, environment: bankConfig().env as PlaidEnv };
}

export async function exchangePublicToken(input: { publicToken: string; ledgerAccountId: string }) {
  const cfg = bankConfig();
  const account = await prisma.ledgerAccount.findUnique({ where: { id: input.ledgerAccountId } });
  if (!account) throw new HttpError(404, "Ledger account not found");
  if (account.type !== "ASSET") throw new HttpError(400, "Link the bank to a cash or other asset account");
  const exchanged = await plaidPost<{ access_token?: string; item_id?: string }>("/item/public_token/exchange", {
    public_token: input.publicToken
  });
  if (!exchanged.access_token || !exchanged.item_id) {
    throw new HttpError(502, "Bank provider did not return an access token", "PLAID_ERROR");
  }
  const accessTokenEnc = encryptSecret(exchanged.access_token, cfg.encryptionKey!);
  const connection = await prisma.bankConnection.upsert({
    where: { ledgerAccountId: account.id },
    create: {
      ledgerAccountId: account.id,
      itemId: exchanged.item_id,
      accessTokenEnc,
      status: "linked"
    },
    update: {
      itemId: exchanged.item_id,
      accessTokenEnc,
      status: "linked",
      syncCursor: null
    }
  });
  return {
    id: connection.id,
    itemId: connection.itemId,
    status: connection.status,
    ledgerAccountId: account.id,
    institutionName: connection.institutionName
  };
}

function inflowFromPlaid(amount: string | number): bigint {
  // Plaid's amount is positive when money leaves the account.
  return -parseMoney(amount);
}

async function upsertBankTransaction(connectionId: string, tx: PlaidTransaction) {
  const currency = (tx.iso_currency_code || "USD").toUpperCase();
  if (currency !== "USD") return "skipped" as const;
  const inflowMinor = inflowFromPlaid(tx.amount);
  const name = tx.name || tx.merchant_name || "Bank transaction";
  const existing = await prisma.bankTransaction.findUnique({
    where: { connectionId_externalId: { connectionId, externalId: tx.transaction_id } }
  });
  if (!existing) {
    await prisma.bankTransaction.create({
      data: {
        connectionId,
        externalId: tx.transaction_id,
        postedOn: new Date(`${tx.date}T00:00:00.000Z`),
        name,
        inflowMinor,
        currency,
        pending: Boolean(tx.pending)
      }
    });
    return "added" as const;
  }
  if (existing.journalEntryId) {
    const changed = existing.inflowMinor !== inflowMinor || existing.name !== name;
    if (changed || existing.pending !== Boolean(tx.pending)) {
      await prisma.bankTransaction.update({ where: { id: existing.id }, data: { needsReview: true } });
    }
    return "review" as const;
  }
  await prisma.bankTransaction.update({
    where: { id: existing.id },
    data: {
      postedOn: new Date(`${tx.date}T00:00:00.000Z`),
      name,
      inflowMinor,
      pending: Boolean(tx.pending),
      removed: false
    }
  });
  return "modified" as const;
}

export async function syncBankConnection(connectionId: string) {
  const cfg = bankConfig();
  if (!cfg.configured || !cfg.encryptionKey) {
    throw new HttpError(503, `Bank linking is not configured. Set: ${cfg.missing.join(", ")}`, "BANK_NOT_CONFIGURED");
  }
  const connection = await prisma.bankConnection.findUnique({ where: { id: connectionId } });
  if (!connection?.accessTokenEnc) throw new HttpError(404, "Linked bank connection not found");
  const accessToken = decryptSecret(connection.accessTokenEnc, cfg.encryptionKey);
  let cursor = connection.syncCursor ?? undefined;
  let hasMore = true;
  let pages = 0;
  const counts = { added: 0, modified: 0, removed: 0, skipped: 0 };
  while (hasMore && pages < 50) {
    pages += 1;
    const page = await plaidPost<PlaidSyncPage>("/transactions/sync", {
      access_token: accessToken,
      cursor,
      count: 100
    });
    for (const tx of page.added ?? []) {
      const result = await upsertBankTransaction(connection.id, tx);
      if (result === "added") counts.added += 1;
      else counts.skipped += 1;
    }
    for (const tx of page.modified ?? []) {
      const result = await upsertBankTransaction(connection.id, tx);
      if (result === "modified" || result === "review") counts.modified += 1;
      else counts.skipped += 1;
    }
    for (const tx of page.removed ?? []) {
      await prisma.bankTransaction.updateMany({
        where: { connectionId: connection.id, externalId: tx.transaction_id },
        data: { removed: true, needsReview: true }
      });
      counts.removed += 1;
    }
    cursor = page.next_cursor;
    hasMore = Boolean(page.has_more);
    if (!cursor && hasMore) break;
  }
  await prisma.bankConnection.update({
    where: { id: connection.id },
    data: { syncCursor: cursor ?? null }
  });
  return counts;
}

export async function listBankTransactions(connectionId?: string) {
  const rows = await prisma.bankTransaction.findMany({
    where: connectionId ? { connectionId } : undefined,
    orderBy: { postedOn: "desc" },
    take: 200,
    include: { connection: { select: { id: true, ledgerAccountId: true, status: true, institutionName: true } } }
  });
  return rows.map((row) => ({
    id: row.id,
    connectionId: row.connectionId,
    ledgerAccountId: row.connection.ledgerAccountId,
    externalId: row.externalId,
    postedOn: row.postedOn.toISOString().slice(0, 10),
    name: row.name,
    inflow: { minor: row.inflowMinor.toString(), amount: formatMinor(row.inflowMinor) },
    pending: row.pending,
    removed: row.removed,
    needsReview: row.needsReview,
    posted: Boolean(row.journalEntryId)
  }));
}

export async function listConnections() {
  const rows = await prisma.bankConnection.findMany({
    include: { ledgerAccount: { select: { id: true, code: true, name: true } } }
  });
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    itemId: row.itemId,
    institutionName: row.institutionName,
    linked: Boolean(row.accessTokenEnc),
    ledgerAccount: row.ledgerAccount
  }));
}

export async function categorizeBankTransaction(id: string, offsetAccountId: string, userId?: string) {
  const row = await prisma.bankTransaction.findUnique({
    where: { id },
    include: { connection: true }
  });
  if (!row || row.removed) throw new HttpError(404, "Bank transaction not found");
  if (row.pending) throw new HttpError(409, "Pending bank transactions cannot be posted to the books");
  if (row.journalEntryId) throw new HttpError(409, "Bank transaction is already posted");
  if (row.inflowMinor === 0n) throw new HttpError(400, "Zero-amount bank transaction");
  const offset = await prisma.ledgerAccount.findUnique({ where: { id: offsetAccountId } });
  if (!offset || !offset.active) throw new HttpError(400, "Offset account was not found");
  const amount = formatMinor(row.inflowMinor < 0n ? -row.inflowMinor : row.inflowMinor);
  const cashId = row.connection.ledgerAccountId;
  const lines =
    row.inflowMinor > 0n
      ? [
          { accountId: cashId, debit: amount },
          { accountId: offset.id, credit: amount }
        ]
      : [
          { accountId: offset.id, debit: amount },
          { accountId: cashId, credit: amount }
        ];
  const entry = await postJournal({
    memo: row.name,
    reference: `bank:${row.externalId}`,
    createdById: userId,
    lines
  });
  const updated = await prisma.bankTransaction.update({
    where: { id },
    data: { journalEntryId: entry.id, needsReview: false }
  });
  return { id: updated.id, journalEntryId: entry.id, posted: true };
}

export async function disconnectBank(connectionId: string) {
  const existing = await prisma.bankConnection.findUnique({ where: { id: connectionId } });
  if (!existing) throw new HttpError(404, "Bank connection not found");
  await prisma.bankConnection.update({
    where: { id: connectionId },
    data: { accessTokenEnc: null, syncCursor: null, status: "disconnected", itemId: null }
  });
  return { id: connectionId, status: "disconnected" };
}
