import { createApp } from "../dist/app.js";

/**
 * Vercel serverless entrypoint.
 *
 * `npm run build` must run first so `dist/` exists. The compiled files use
 * real `.js` imports, which the Vercel Node bundler can trace.
 *
 * `/health` is rewritten to `/api/health` in vercel.json.
 * Deploy the Next.js dashboard as its own Vercel project with root directory `frontend`.
 */
const app = createApp();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export default function handler(req: any, res: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (app as any)(req, res);
}
