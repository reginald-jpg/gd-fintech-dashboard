import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdmin, requireAuth } from "../middleware/requireAuth.js";
import { prisma } from "../services/prisma.js";
import {
  createTrustApiKey,
  createUser,
  listUsers,
  login,
  logout,
  me,
  revokeTrustApiKey
} from "../controllers/authController.js";
import {
  getCategories,
  getJournals,
  getLedgerAccounts,
  getReports,
  postCategory,
  postJournalEntry,
  postLedgerAccount
} from "../controllers/ledgerController.js";
import {
  getInvoiceById,
  getInvoices,
  postInvoice,
  postIssueInvoice,
  postPayInvoice,
  postVoidInvoice
} from "../controllers/invoiceController.js";
import {
  deleteConnection,
  getBankStatus,
  getBankTransactions,
  getConnections,
  postCategorize,
  postExchangeToken,
  postLinkToken,
  postSync
} from "../controllers/bankController.js";
import { getAccounts, postAccount, postAccountTransaction } from "../controllers/accountsController.js";
import { authRateLimit } from "../middleware/rateLimit.js";

export const booksRouter = Router();

booksRouter.post("/auth/login", authRateLimit, asyncHandler(login));
booksRouter.post("/auth/logout", asyncHandler(logout));
booksRouter.get("/auth/me", requireAuth, asyncHandler(me));

booksRouter.get("/users", requireAuth, requireAdmin, asyncHandler(listUsers));
booksRouter.post("/users", (req, res, next) => {
  prisma.user
    .count()
    .then((count) => {
      if (count === 0) {
        asyncHandler(createUser)(req, res, next);
        return;
      }
      requireAuth(req, res, (authErr) => {
        if (authErr) return next(authErr);
        requireAdmin(req, res, (adminErr) => {
          if (adminErr) return next(adminErr);
          asyncHandler(createUser)(req, res, next);
        });
      });
    })
    .catch(next);
});

booksRouter.post("/admin/trust-keys", requireAuth, requireAdmin, asyncHandler(createTrustApiKey));
booksRouter.post("/admin/trust-keys/:id/revoke", requireAuth, requireAdmin, asyncHandler(revokeTrustApiKey));

booksRouter.get("/ledger/accounts", requireAuth, asyncHandler(getLedgerAccounts));
booksRouter.post("/ledger/accounts", requireAuth, asyncHandler(postLedgerAccount));
booksRouter.get("/ledger/categories", requireAuth, asyncHandler(getCategories));
booksRouter.post("/ledger/categories", requireAuth, asyncHandler(postCategory));
booksRouter.post("/ledger/journals", requireAuth, asyncHandler(postJournalEntry));
booksRouter.get("/ledger/journals", requireAuth, asyncHandler(getJournals));
booksRouter.get("/ledger/reports", requireAuth, asyncHandler(getReports));

booksRouter.get("/invoices", requireAuth, asyncHandler(getInvoices));
booksRouter.post("/invoices", requireAuth, asyncHandler(postInvoice));
booksRouter.get("/invoices/:id", requireAuth, asyncHandler(getInvoiceById));
booksRouter.post("/invoices/:id/issue", requireAuth, asyncHandler(postIssueInvoice));
booksRouter.post("/invoices/:id/pay", requireAuth, asyncHandler(postPayInvoice));
booksRouter.post("/invoices/:id/void", requireAuth, asyncHandler(postVoidInvoice));

booksRouter.get("/accounts", requireAuth, asyncHandler(getAccounts));
booksRouter.post("/accounts", requireAuth, asyncHandler(postAccount));
booksRouter.post("/accounts/:id/transactions", requireAuth, asyncHandler(postAccountTransaction));

booksRouter.get("/bank/status", requireAuth, asyncHandler(getBankStatus));
booksRouter.post("/bank/link-token", requireAuth, asyncHandler(postLinkToken));
booksRouter.post("/bank/exchange", requireAuth, asyncHandler(postExchangeToken));
booksRouter.get("/bank/connections", requireAuth, asyncHandler(getConnections));
booksRouter.post("/bank/connections/:id/sync", requireAuth, asyncHandler(postSync));
booksRouter.delete("/bank/connections/:id", requireAuth, asyncHandler(deleteConnection));
booksRouter.get("/bank/transactions", requireAuth, asyncHandler(getBankTransactions));
booksRouter.post("/bank/transactions/:id/categorize", requireAuth, asyncHandler(postCategorize));
