/**
 * NEW FILE — Versioned Trust Layer routes (mounted at /api/v1).
 */
import { Router } from "express";
import {
  getAuditLog,
  getLiquidityScore,
  postAtmVerify,
  postCheckoutVerify,
  postE2EFlow,
  postInsuranceClaimVerify,
  postInterbankVerify,
  postLotteryPayoutVerify,
  postProofOfFunds,
  postRwaVerify,
  postVerifyLiquidity
} from "../controllers/trustLayerController.js";
import { requireModule, trustContextMiddleware } from "../trust/middleware/trustContext.js";
import { asyncHandler } from "../middleware/asyncHandler.js";

export const trustLayerRouter = Router();

trustLayerRouter.use(trustContextMiddleware);

trustLayerRouter.post("/verifyLiquidity", requireModule("LIQUIDITY_REALTIME"), asyncHandler(postVerifyLiquidity));
trustLayerRouter.post("/proofOfFunds", requireModule("PROOF_OF_FUNDS"), asyncHandler(postProofOfFunds));
trustLayerRouter.get("/liquidityScore", requireModule("LIQUIDITY_SCORING"), asyncHandler(getLiquidityScore));
trustLayerRouter.post("/checkoutVerify", requireModule("CHECKOUT_VERIFY"), asyncHandler(postCheckoutVerify));
trustLayerRouter.get("/auditLog", asyncHandler(getAuditLog));
trustLayerRouter.post("/rwa/verify", requireModule("RWA_INTEGRITY"), asyncHandler(postRwaVerify));
trustLayerRouter.post("/atm/verify", requireModule("ATM_INTERBANK"), asyncHandler(postAtmVerify));
trustLayerRouter.post("/interbank/verify", requireModule("ATM_INTERBANK"), asyncHandler(postInterbankVerify));
trustLayerRouter.post("/insurance/claimVerify", requireModule("INSURANCE_CLAIM"), asyncHandler(postInsuranceClaimVerify));
trustLayerRouter.post("/lottery/payoutVerify", requireModule("LOTTERY_PAYOUT"), asyncHandler(postLotteryPayoutVerify));
trustLayerRouter.post("/flows/e2e-liquidity", asyncHandler(postE2EFlow));
