import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

function scrypt(password: string, salt: Buffer, keyLen: number, params: { N: number; r: number; p: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, keyLen, params, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (stored.startsWith("scrypt$")) {
    const parts = stored.split("$");
    if (parts.length !== 6) return false;
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    let actual: Buffer;
    try {
      actual = await scrypt(password, salt, expected.length, {
        N: Number(parts[1]),
        r: Number(parts[2]),
        p: Number(parts[3])
      });
    } catch {
      return false;
    }
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }

  // Legacy unsalted SHA-256 hex from earlier seeds. New passwords are scrypt.
  const legacy = Buffer.from(sha256Hex(password), "utf8");
  const storedBuf = Buffer.from(stored, "utf8");
  if (legacy.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(legacy, storedBuf);
}
