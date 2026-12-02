import type { Request, Response } from "express";
import { z } from "zod";
import crypto from "node:crypto";
import { prisma } from "../services/prisma.js";
import { hashPassword, sha256Hex, verifyPassword } from "../services/password.js";
import { createSession, revokeRequestToken, sessionCookieName, sessionMaxAgeMs } from "../services/sessionAuth.js";
import { HttpError } from "../middleware/errorHandler.js";

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

const CreateUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(12),
  role: z.enum(["ADMIN", "USER"]).optional()
});

function setSessionCookie(res: Response, token: string) {
  res.cookie(sessionCookieName(), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionMaxAgeMs()
  });
}

export async function login(req: Request, res: Response) {
  const body = LoginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    throw new HttpError(401, "Invalid email or password", "INVALID_LOGIN");
  }
  if (!user.passwordHash.startsWith("scrypt$")) {
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(body.password) }
    });
  }
  const session = await createSession(user.id);
  setSessionCookie(res, session.token);
  res.json({
    token: session.token,
    expiresAt: session.expiresAt.toISOString(),
    user: { id: user.id, email: user.email, role: user.role }
  });
}

export async function logout(req: Request, res: Response) {
  await revokeRequestToken(req);
  res.clearCookie(sessionCookieName(), { path: "/" });
  res.json({ ok: true });
}

export async function me(req: Request, res: Response) {
  res.json({ user: req.authUser });
}

export async function listUsers(_req: Request, res: Response) {
  const users = await prisma.user.findMany({
    select: { id: true, email: true, role: true, createdAt: true, updatedAt: true },
    orderBy: { createdAt: "desc" },
    take: 50
  });
  res.json({ users });
}

export async function createUser(req: Request, res: Response) {
  const body = CreateUserSchema.parse(req.body);
  const email = body.email.toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new HttpError(409, "Email already exists", "EMAIL_EXISTS");

  const count = await prisma.user.count();
  const role = count === 0 ? "ADMIN" : body.role && req.authUser?.role === "ADMIN" ? body.role : "USER";
  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(body.password), role },
    select: { id: true, email: true, role: true, createdAt: true }
  });
  res.status(201).json({ user });
}

const TrustKeySchema = z.object({
  tenantSlug: z.string().min(1),
  label: z.string().min(1).optional()
});

export async function createTrustApiKey(req: Request, res: Response) {
  const body = TrustKeySchema.parse(req.body);
  const tenant = await prisma.tenant.findUnique({ where: { slug: body.tenantSlug } });
  if (!tenant) throw new HttpError(404, "Tenant not found");
  const token = `gd_${crypto.randomBytes(24).toString("base64url")}`;
  const created = await prisma.trustApiKey.create({
    data: {
      tenantId: tenant.id,
      keyHash: sha256Hex(token),
      label: body.label,
      roles: ["verify"]
    }
  });
  res.status(201).json({
    id: created.id,
    tenantSlug: tenant.slug,
    label: created.label,
    token
  });
}

export async function revokeTrustApiKey(req: Request, res: Response) {
  const id = String(req.params.id);
  const key = await prisma.trustApiKey.findUnique({ where: { id } });
  if (!key) throw new HttpError(404, "API key not found");
  await prisma.trustApiKey.update({ where: { id }, data: { revokedAt: new Date() } });
  res.json({ id, revoked: true });
}
