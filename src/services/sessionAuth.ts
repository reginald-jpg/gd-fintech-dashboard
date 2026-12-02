import crypto from "node:crypto";
import type { Request } from "express";
import { prisma } from "./prisma.js";
import { sha256Hex } from "./password.js";

const COOKIE = "gd_session";

function ttlMs() {
  const hours = Number(process.env.SESSION_TTL_HOURS ?? 12);
  if (!Number.isFinite(hours) || hours <= 0) return 12 * 60 * 60 * 1000;
  return hours * 60 * 60 * 1000;
}

export function sessionCookieName() {
  return COOKIE;
}

export function sessionMaxAgeMs() {
  return ttlMs();
}

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + ttlMs());
  await prisma.session.create({
    data: { userId, tokenHash: sha256Hex(token), expiresAt }
  });
  return { token, expiresAt };
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

export function tokenFromRequest(req: Request): string | undefined {
  const headerToken = req.header("x-session-token")?.trim();
  if (headerToken) return headerToken;
  const cookie = readCookie(req, COOKIE);
  if (cookie) return cookie;
  const authorization = req.header("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    return authorization.slice(7).trim();
  }
  return undefined;
}

export async function userFromRequest(req: Request) {
  const token = tokenFromRequest(req);
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256Hex(token) },
    include: { user: { select: { id: true, email: true, role: true } } }
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  return session.user;
}

export async function revokeRequestToken(req: Request) {
  const token = tokenFromRequest(req);
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: sha256Hex(token) } });
}
