/**
 * NEW FILE — Policy / compliance pre-check orchestration (integrate vendor AML/KYC APIs here).
 */
import { REGION_COMPLIANCE } from "../config/regions.js";
import type { RegionProfile, TrustModuleKey } from "../types.js";
import { parseMoney } from "../../ledger/money.js";

export interface CompliancePrecheckResult {
  region: RegionProfile;
  module: TrustModuleKey;
  checks: Record<string, "PASS" | "FAIL" | "REVIEW" | "SKIPPED">;
  decision: "ALLOW" | "DENY" | "REVIEW";
  policyVersion: string;
}

const POLICY_VERSION = "trust-policy-0.1.0";

export function runPrechecks(
  region: RegionProfile,
  module: TrustModuleKey,
  context: {
    amount?: number | string;
    amountMinor?: bigint;
    corridor?: string;
    insuranceClaimId?: string;
    lotteryTicketId?: string;
  }
): CompliancePrecheckResult {
  const pack = REGION_COMPLIANCE[region];
  const checks: CompliancePrecheckResult["checks"] = {};
  const amountMinor =
    context.amountMinor ?? (context.amount != null ? parseMoney(context.amount) : 0n);

  for (const c of pack.requiredPreChecks) {
    // Deterministic sandbox: escalate HIGH_RISK + large amount to REVIEW. $50,000.00 = 5_000_000 cents.
    if (region === "HIGH_RISK" && amountMinor > 5_000_000n && c === "VELOCITY") {
      checks[c] = "REVIEW";
    } else if (module === "LOTTERY_PAYOUT" && c === "GAMING_REG") {
      checks[c] = "SKIPPED";
    } else {
      checks[c] = "PASS";
    }
  }

  if (module === "INSURANCE_CLAIM" && context.insuranceClaimId) {
    checks.INSURANCE_FRAUD = "PASS";
  }
  if (module === "LOTTERY_PAYOUT" && context.lotteryTicketId) {
    checks.GAMING_REG = "REVIEW";
  }

  const anyFail = Object.values(checks).some((v) => v === "FAIL");
  const anyReview = Object.values(checks).some((v) => v === "REVIEW");
  const decision: CompliancePrecheckResult["decision"] = anyFail ? "DENY" : anyReview ? "REVIEW" : "ALLOW";

  return { region, module, checks, decision, policyVersion: POLICY_VERSION };
}
