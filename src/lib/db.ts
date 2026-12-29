import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  __shopgradePrisma?: PrismaClient;
};

export function db(): PrismaClient {
  if (!globalForPrisma.__shopgradePrisma) {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATABASE_URL is not configured");
    }
    globalForPrisma.__shopgradePrisma = new PrismaClient({
      log:
        process.env.NODE_ENV === "development"
          ? ["warn", "error"]
          : ["error"],
    });
  }
  return globalForPrisma.__shopgradePrisma;
}

export async function disconnectDb(): Promise<void> {
  if (globalForPrisma.__shopgradePrisma) {
    await globalForPrisma.__shopgradePrisma.$disconnect();
    globalForPrisma.__shopgradePrisma = undefined;
  }
}
