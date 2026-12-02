import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { decryptSecret, encryptSecret, parseJsonDecimals } from "./bankCrypto.js";

describe("bank token encryption", () => {
  const key = crypto.randomBytes(32).toString("base64");

  it("round-trips a token and does not store the plaintext in the ciphertext wrapper", () => {
    const token = "access-sandbox-not-a-real-secret";
    const stored = encryptSecret(token, key);
    expect(stored.startsWith("v1.")).toBe(true);
    expect(stored.includes(token)).toBe(false);
    expect(decryptSecret(stored, key)).toBe(token);
  });

  it("rejects a key that is not 32 bytes", () => {
    expect(() => encryptSecret("token", Buffer.from("short").toString("base64"))).toThrow(/32 bytes/);
  });

  it("keeps decimal amounts as strings when parsing provider JSON", () => {
    const parsed = parseJsonDecimals('{"amount":12.34,"count":2,"nested":{"fee":0.10}}') as {
      amount: string;
      count: number;
      nested: { fee: string };
    };
    expect(parsed.amount).toBe("12.34");
    expect(parsed.nested.fee).toBe("0.10");
    expect(parsed.count).toBe(2);
  });
});
