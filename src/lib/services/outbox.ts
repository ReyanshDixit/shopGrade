import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

export function outboxEventData(
  topic: string,
  payload: Prisma.InputJsonValue,
): Prisma.OutboxEventUncheckedCreateInput {
  return {
    topic,
    payload,
    status: "PENDING",
    availableAt: new Date(),
  };
}

export async function enqueueOutbox(
  tx: Prisma.TransactionClient,
  topic: string,
  payload: Prisma.InputJsonValue,
): Promise<void> {
  await tx.outboxEvent.create({ data: outboxEventData(topic, payload) });
}

export async function claimOutboxBatch(limit = 50) {
  const now = new Date();
  const candidates = await db().outboxEvent.findMany({
    where: { OR: [{ status: "PENDING", availableAt: { lte: now } }, { status: "PROCESSING", updatedAt: { lt: new Date(now.getTime() - 5 * 60_000) } }] },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  const claimed: typeof candidates = [];
  for (const event of candidates) {
    const result = await db().outboxEvent.updateMany({
      where: {
        id: event.id,
        OR: [
          { status: "PENDING", availableAt: { lte: now } },
          { status: "PROCESSING", updatedAt: { lt: new Date(now.getTime() - 5 * 60_000) } },
        ],
      },
      data: { status: "PROCESSING", attempts: { increment: 1 } },
    });
    if (result.count === 1) claimed.push({ ...event, attempts: event.attempts + 1 });
  }
  return claimed;
}
