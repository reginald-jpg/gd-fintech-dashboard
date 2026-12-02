/**
 * Tenant + API-key resolution.
 * Sandbox (non-production, unless TRUST_SANDBOX_MODE=false) allows demo calls.
 * Production requires a database-backed key and ignores client-supplied module lists.
 */
import type { NextFunction, Request, Response } from "express";
import crypto from "node:crypto";
import { HttpError } from "../../middleware/errorHandler.js";
import { isTrustSandbox } from "../../config/env.js";
import { sha256Hex } from "../../services/password.js";
import { prisma } from "../../services/prisma.js";
import type { RegionProfile, TrustModuleKey } from "../types.js";
import { SANDBOX_DEFAULT_MODULES } from "../config/featureFlags.js";

const KNOWN_MODULES = new Set<string>([
  "LIQUIDITY_REALTIME",
  "PROOF_OF_FUNDS",
  "LIQUIDITY_SCORING",
  "FRAUD_GRAPH",
  "SETTLEMENT_BRIDGE",
  "CHECKOUT_VERIFY",
  "TREASURY_DASHBOARD",
  "INSURANCE_CLAIM",
  "LOTTERY_PAYOUT",
  "VENDOR_VERIFY",
  "RWA_INTEGRITY",
  "ATM_INTERBANK"
]);

function parseRegion(header: string | undefined): RegionProfile {
  const region = (header ?? "US").toUpperCase();
  if (region === "US" || region === "EU" || region === "APAC" || region === "LATAM" || region === "HIGH_RISK") {
    return region;
  }
  return "US";
}

function knownModules(values: Iterable<string>): Set<TrustModuleKey> {
  const modules = new Set<TrustModuleKey>();
  for (const value of values) {
    const key = value.trim();
    if (KNOWN_MODULES.has(key)) modules.add(key as TrustModuleKey);
  }
  return modules;
}

export function trustContextMiddleware(req: Request, _res: Response, next: NextFunction) {
  const sandbox = isTrustSandbox();
  const apiKey = (req.header("x-api-key") ?? req.header("authorization")?.replace(/^Bearer\s+/i, ""))?.trim();

  const resolve = async () => {
    if (!sandbox && !apiKey) {
      throw new HttpError(401, "API key required", "TRUST_AUTH");
    }

    let tenantId = req.header("x-tenant-id")?.trim() || (sandbox ? "tenant_sandbox" : "");
    let modules = knownModules(SANDBOX_DEFAULT_MODULES);
    let apiKeyId: string | undefined;

    if (!sandbox) {
      const key = await prisma.trustApiKey.findFirst({
        where: { keyHash: sha256Hex(apiKey!), revokedAt: null },
        include: { tenant: true }
      });
      if (!key) throw new HttpError(401, "Invalid API key", "TRUST_AUTH");
      if (tenantId && tenantId !== key.tenant.slug && tenantId !== key.tenant.id) {
        throw new HttpError(403, "API key does not belong to this tenant", "TENANT_MISMATCH");
      }
      tenantId = key.tenant.slug;
      const enabled = await prisma.tenantTrustModule.findMany({
        where: { tenantId: key.tenantId, enabled: true }
      });
      modules = knownModules(enabled.map((row) => row.moduleKey));
      apiKeyId = key.id;
    } else if (!tenantId) {
      throw new HttpError(400, "x-tenant-id required", "TENANT_REQUIRED");
    } else {
      const header = req.header("x-trust-modules");
      if (header?.trim()) modules = knownModules(header.split(","));
      if (apiKey) apiKeyId = sha256Hex(apiKey).slice(0, 16);
    }

    req.trustContext = {
      tenantId,
      region: parseRegion(req.header("x-trust-region")),
      modules,
      apiKeyId,
      correlationId: req.header("x-correlation-id")?.trim() || crypto.randomUUID()
    };
  };

  resolve().then(() => next()).catch(next);
}

export function requireModule(module: TrustModuleKey) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ctx = req.trustContext;
    if (!ctx) return next(new HttpError(500, "Trust context missing"));
    if (!ctx.modules.has(module)) {
      return next(new HttpError(403, `Module ${module} not enabled for tenant`, "MODULE_DISABLED"));
    }
    next();
  };
}
