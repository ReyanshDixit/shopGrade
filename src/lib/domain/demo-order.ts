export interface DemoDeliveryWindow {
  etaFrom: string;
  etaTo: string;
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function readDemoDeliveryWindow(
  events: readonly { type: string; metadata?: unknown }[] | undefined,
): DemoDeliveryWindow | null {
  const event = events?.find((entry) => entry.type === "demo.order_placed");
  if (!event?.metadata || typeof event.metadata !== "object" || Array.isArray(event.metadata)) {
    return null;
  }
  const { etaFrom, etaTo } = event.metadata as Record<string, unknown>;
  if (!validDate(etaFrom) || !validDate(etaTo) || etaTo < etaFrom) return null;
  return { etaFrom, etaTo };
}
