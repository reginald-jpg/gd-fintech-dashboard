import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGINS: z.string().optional(),
  LOG_LEVEL: z.string().optional(),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().optional(),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().optional(),
  /** Explicit true/false. When omitted, sandbox is on only outside production. */
  TRUST_SANDBOX_MODE: z.enum(["true", "false"]).optional(),
  TRUST_SIGNING_SECRET: z.string().optional(),
  TRUST_SIGNING_KEY_ID: z.string().optional(),
  PLAID_CLIENT_ID: z.string().optional(),
  PLAID_SECRET: z.string().optional(),
  PLAID_ENV: z.enum(["sandbox", "development", "production"]).optional(),
  BANK_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().optional()
});

export type Env = z.infer<typeof EnvSchema>;

/** Production fails closed. Development and test stay open for the local demo. */
export function isTrustSandbox(): boolean {
  const flag = process.env.TRUST_SANDBOX_MODE;
  if (flag === "true") return true;
  if (flag === "false") return false;
  return process.env.NODE_ENV !== "production";
}

export function loadEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${message}`);
  }
  return parsed.data;
}

