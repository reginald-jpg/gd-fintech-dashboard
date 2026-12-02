/**
 * Kept for older imports. The live user routes are on booksRouter,
 * including the one-time bootstrap when the database has no users.
 */
import { Router } from "express";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAdmin, requireAuth } from "../middleware/requireAuth.js";
import { createUser, listUsers } from "../controllers/authController.js";

export const usersRouter = Router();

usersRouter.get("/users", requireAuth, requireAdmin, asyncHandler(listUsers));
usersRouter.post("/users", requireAuth, requireAdmin, asyncHandler(createUser));
