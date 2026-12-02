"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { apiBaseUrl } from "../../lib/apiBase";

type Money = { amount: string };
type LedgerAccount = { id: string; code: string; name: string; type: string };
type Reports = {
  trialBalance: {
    balanced: boolean;
    debit: Money;
    credit: Money;
    accounts: Array<{ code: string; name: string; type: string; debit: Money; credit: Money }>;
  };
  profitAndLoss: { income: Money; expenses: Money; netIncome: Money };
  balanceSheet: { balanced: boolean; assets: Money; liabilities: Money; equity: Money; netIncome: Money };
};
type BankStatus = { configured: boolean; missing: string[]; environment: string };
type BankConnection = { id: string; status: string; ledgerAccount: { code: string; name: string } };

declare global {
  interface Window {
    Plaid?: {
      create: (opts: {
        token: string;
        onSuccess: (publicToken: string) => void;
      }) => { open: () => void };
    };
  }
}

function authHeaders(): HeadersInit {
  const token = typeof window === "undefined" ? null : sessionStorage.getItem("gd_token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export default function BooksPage() {
  const api = apiBaseUrl();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [reports, setReports] = useState<Reports | null>(null);
  const [bank, setBank] = useState<BankStatus | null>(null);
  const [connections, setConnections] = useState<BankConnection[]>([]);
  const [cashAccountId, setCashAccountId] = useState("");
  const [linking, setLinking] = useState(false);
  const [debitId, setDebitId] = useState("");
  const [creditId, setCreditId] = useState("");
  const [amount, setAmount] = useState("25.00");
  const [memo, setMemo] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    const headers = authHeaders();
    const [accountRes, reportRes, bankRes, connectionRes] = await Promise.all([
      fetch(`${api}/v1/ledger/accounts`, { headers, cache: "no-store" }),
      fetch(`${api}/v1/ledger/reports`, { headers, cache: "no-store" }),
      fetch(`${api}/v1/bank/status`, { headers, cache: "no-store" }),
      fetch(`${api}/v1/bank/connections`, { headers, cache: "no-store" }),
    ]);
    if (accountRes.status === 401 || reportRes.status === 401) {
      setError("Sign in to use the company books.");
      setAccounts([]);
      setReports(null);
      return;
    }
    if (!accountRes.ok || !reportRes.ok) {
      setError("The books API did not respond. Is the server running?");
      return;
    }
    const accountBody = await accountRes.json();
    const reportBody = await reportRes.json();
    const nextAccounts: LedgerAccount[] = accountBody.accounts ?? [];
    setAccounts(nextAccounts);
    setCashAccountId((current) => current || nextAccounts.find((account) => account.code === "1000")?.id || nextAccounts[0]?.id || "");
    setReports(reportBody);
    if (bankRes.ok) setBank(await bankRes.json());
    if (connectionRes.ok) {
      const connectionBody = await connectionRes.json();
      setConnections(connectionBody.connections ?? []);
    }
    setError(null);
  }

  useEffect(() => {
    setReady(true);
    load().catch(() => setError("The books API did not respond. Is the server running?"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connectBank() {
    if (!cashAccountId) return;
    setLinking(true);
    setError(null);
    try {
      const response = await fetch(`${api}/v1/bank/link-token`, {
        method: "POST",
        headers: authHeaders(),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || "Could not start the bank connection");
      await new Promise<void>((resolve, reject) => {
        if (window.Plaid) {
          resolve();
          return;
        }
        const script = document.createElement("script");
        script.src = "https://cdn.plaid.com/link/v2/stable/link-initialize.js";
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Could not load the bank connection window"));
        document.body.appendChild(script);
      });
      if (!window.Plaid) throw new Error("Bank connection window is unavailable");
      const ledgerAccountId = cashAccountId;
      window.Plaid.create({
        token: body.linkToken,
        onSuccess: (publicToken: string) => {
          void fetch(`${api}/v1/bank/exchange`, {
            method: "POST",
            headers: authHeaders(),
            body: JSON.stringify({ publicToken, ledgerAccountId }),
          })
            .then(async (exchange) => {
              if (!exchange.ok) {
                const errBody = await exchange.json().catch(() => ({}));
                setError(errBody?.error?.message || "The bank did not connect");
              }
              setLinking(false);
              await load();
            })
            .catch(() => {
              setError("The bank did not connect");
              setLinking(false);
            });
        },
      }).open();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start the bank connection");
      setLinking(false);
    }
  }

  async function postJournal(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`${api}/v1/ledger/journals`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          memo,
          lines: [
            { accountId: debitId, debit: amount },
            { accountId: creditId, credit: amount },
          ],
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error?.message || "Journal was rejected");
      setMemo("");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Journal was rejected");
    } finally {
      setSaving(false);
    }
  }

  if (!ready) return null;
  const signedIn = typeof window !== "undefined" && Boolean(sessionStorage.getItem("gd_token"));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Company books</h1>
        <p className="mt-2 text-sm text-slate-400">
          Double-entry journal, trial balance, and profit and loss. Amounts are stored in cents.
        </p>
      </div>

      {!signedIn && (
        <p className="text-sm text-slate-300">
          <Link href="/login" className="text-cyan-300 underline">Sign in</Link> with the company admin account.
        </p>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">{error}</div>
      )}

      {reports && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <p className="text-xs text-slate-400">Trial balance</p>
            <p className="mt-2 text-lg font-semibold text-slate-50">
              {reports.trialBalance.balanced ? "In balance" : "Out of balance"}
            </p>
            <p className="mt-1 text-xs text-slate-400">Debits {reports.trialBalance.debit.amount} · Credits {reports.trialBalance.credit.amount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <p className="text-xs text-slate-400">Net income</p>
            <p className="mt-2 text-lg font-semibold text-emerald-300">${reports.profitAndLoss.netIncome.amount}</p>
            <p className="mt-1 text-xs text-slate-400">Income {reports.profitAndLoss.income.amount} · Expenses {reports.profitAndLoss.expenses.amount}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <p className="text-xs text-slate-400">Balance sheet</p>
            <p className="mt-2 text-lg font-semibold text-slate-50">Assets ${reports.balanceSheet.assets.amount}</p>
            <p className="mt-1 text-xs text-slate-400">
              {reports.balanceSheet.balanced ? "Assets equal liabilities and equity" : "Out of balance"}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={postJournal} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Post a journal entry</h2>
        <div className="grid gap-3 md:grid-cols-4">
          <select value={debitId} onChange={(e) => setDebitId(e.target.value)} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-2 text-sm" required>
            <option value="">Debit account</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.code} {account.name}</option>
            ))}
          </select>
          <select value={creditId} onChange={(e) => setCreditId(e.target.value)} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-2 text-sm" required>
            <option value="">Credit account</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>{account.code} {account.name}</option>
            ))}
          </select>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-2 text-sm" placeholder="25.00" required />
          <input value={memo} onChange={(e) => setMemo(e.target.value)} className="rounded-md border border-slate-700 bg-slate-950 px-2 py-2 text-sm" placeholder="Memo" />
        </div>
        <button type="submit" disabled={saving || !signedIn} className="rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-slate-950 disabled:opacity-50">
          {saving ? "Posting…" : "Post entry"}
        </button>
      </form>

      {reports && (
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Debit</th>
                <th className="px-3 py-2">Credit</th>
              </tr>
            </thead>
            <tbody>
              {reports.trialBalance.accounts.map((row) => (
                <tr key={row.code} className="border-t border-slate-800">
                  <td className="px-3 py-2 text-slate-100">{row.code} {row.name}</td>
                  <td className="px-3 py-2 text-slate-400">{row.type}</td>
                  <td className="px-3 py-2">{row.debit.amount}</td>
                  <td className="px-3 py-2">{row.credit.amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
        <h2 className="text-sm font-semibold text-slate-200">Bank connection</h2>
        {bank ? (
          <div className="text-sm text-slate-300">
            <p>Provider environment: {bank.environment}. {bank.configured ? "Credentials are set." : "Not ready to link a live account."}</p>
            {!bank.configured && (
              <ul className="mt-2 list-disc pl-5 text-xs text-amber-200">
                {bank.missing.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            )}
            {bank.configured && (
              <div className="mt-3 flex flex-col gap-2 md:flex-row">
                <select
                  value={cashAccountId}
                  onChange={(e) => setCashAccountId(e.target.value)}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-2 text-sm"
                >
                  {accounts.filter((account) => account.type === "ASSET").map((account) => (
                    <option key={account.id} value={account.id}>{account.code} {account.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={linking || !cashAccountId}
                  onClick={() => void connectBank()}
                  className="rounded-md bg-cyan-500 px-3 py-2 text-sm font-medium text-slate-950 disabled:opacity-50"
                >
                  {linking ? "Opening the bank…" : "Connect bank"}
                </button>
              </div>
            )}
            {connections.map((connection) => (
              <p key={connection.id} className="mt-2 text-xs text-slate-400">
                {connection.ledgerAccount.code} {connection.ledgerAccount.name}: {connection.status}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">Bank status loads after you sign in.</p>
        )}
      </section>
    </div>
  );
}
