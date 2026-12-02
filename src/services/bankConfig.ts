export type PlaidEnv = "sandbox" | "development" | "production";

const HOSTS: Record<PlaidEnv, string> = {
  sandbox: "https://sandbox.plaid.com",
  development: "https://development.plaid.com",
  production: "https://production.plaid.com"
};

export function bankConfig() {
  const clientId = process.env.PLAID_CLIENT_ID?.trim() || "";
  const secret = process.env.PLAID_SECRET?.trim() || "";
  const envRaw = process.env.PLAID_ENV?.trim() || "";
  const env: PlaidEnv = envRaw === "development" || envRaw === "production" || envRaw === "sandbox" ? envRaw : "sandbox";
  const encryptionKey = process.env.BANK_TOKEN_ENCRYPTION_KEY?.trim() || "";
  const missing: string[] = [];
  if (!clientId) missing.push("PLAID_CLIENT_ID");
  if (!secret) missing.push("PLAID_SECRET");
  if (!encryptionKey) missing.push("BANK_TOKEN_ENCRYPTION_KEY");
  if (!envRaw) missing.push("PLAID_ENV");
  return {
    provider: "plaid" as const,
    clientId,
    secret,
    env,
    host: HOSTS[env],
    encryptionKey,
    missing,
    configured: missing.length === 0
  };
}
