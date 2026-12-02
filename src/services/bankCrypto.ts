import crypto from "node:crypto";

export class BankCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BankCryptoError";
  }
}

export function decodeEncryptionKey(keyB64: string): Buffer {
  const key = Buffer.from(keyB64.trim(), "base64");
  if (key.length !== 32) {
    throw new BankCryptoError("BANK_TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
  }
  return key;
}

/** AES-256-GCM. Output does not include the plaintext. */
export function encryptSecret(plain: string, keyB64: string): string {
  const key = decodeEncryptionKey(keyB64);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string, keyB64: string): string {
  const key = decodeEncryptionKey(keyB64);
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new BankCryptoError("Unknown token ciphertext");
  const iv = Buffer.from(parts[1], "base64url");
  const tag = Buffer.from(parts[2], "base64url");
  const data = Buffer.from(parts[3], "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/**
 * JSON.parse turns decimals into binary floats. Quote decimal literals first so
 * bank amounts stay exact strings. Integers within JSON's safe range stay numbers.
 */
export function parseJsonDecimals(text: string): unknown {
  const quoted = text.replace(/(-?\d+\.\d+(?:[eE][+-]?\d+)?)(?=\s*[,}\]])/g, '"$1"');
  return JSON.parse(quoted);
}
