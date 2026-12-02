import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./errorHandler.js";
import { userFromRequest } from "../services/sessionAuth.js";

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  userFromRequest(req)
    .then((user) => {
      if (!user) {
        next(new HttpError(401, "Authentication required", "AUTH_REQUIRED"));
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(next);
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.authUser) {
    next(new HttpError(401, "Authentication required", "AUTH_REQUIRED"));
    return;
  }
  if (req.authUser.role !== "ADMIN") {
    next(new HttpError(403, "Admin role required", "ADMIN_REQUIRED"));
    return;
  }
  next();
}
