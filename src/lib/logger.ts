import pino from "pino";
import { getEnv } from "@/lib/env";

const globalForLogger = globalThis as unknown as {
  __shopgradeLogger?: pino.Logger;
};

export function getLogger(): pino.Logger {
  if (!globalForLogger.__shopgradeLogger) {
    let level = "info";
    try {
      level = getEnv().LOG_LEVEL;
    } catch {
      level = process.env.LOG_LEVEL ?? "info";
    }
    globalForLogger.__shopgradeLogger = pino({
      level,
      base: { service: "shopgrade", env: process.env.NODE_ENV ?? "development" },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level(label) {
          return { level: label };
        },
      },
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "password",
          "passwordHash",
          "token",
          "refreshToken",
          "secret",
          "*.password",
          "*.token",
          "*.secret",
        ],
        censor: "[redacted]",
      },
    });
  }
  return globalForLogger.__shopgradeLogger;
}

export const logger = getLogger();

export function createRequestLogger(requestId: string, extra?: Record<string, unknown>) {
  return logger.child({ requestId, ...extra });
}
