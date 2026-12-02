import pinoHttpImport, { type HttpLogger, type Options } from "pino-http";

type PinoHttpFactory = (opts?: Options) => HttpLogger;
const pinoHttp = pinoHttpImport as unknown as PinoHttpFactory;

export const requestLogger = pinoHttp({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "production" ? "info" : "debug"),
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-api-key']",
      "req.headers['x-session-token']",
      "req.body.password",
      "req.body.publicToken",
      "req.body.public_token",
      "req.body.access_token",
      "req.body.accessToken",
      "req.body.token",
      "res.headers['set-cookie']"
    ],
    remove: true
  }
});

