/**
 * Single HTTP entrypoint. Trust Layer, books, and legacy /api/* share one process.
 */
import "dotenv/config";
import { createApp } from "./app.js";
import { isTrustSandbox, loadEnv } from "./config/env.js";

const env = loadEnv();
const app = createApp();

app.listen(env.PORT, "0.0.0.0", () => {
  // eslint-disable-next-line no-console
  console.log(`GD Fintech API listening on 0.0.0.0:${env.PORT}`);
  // eslint-disable-next-line no-console
  console.log(`Trust sandbox mode: ${isTrustSandbox() ? "ON" : "OFF"}`);
});
