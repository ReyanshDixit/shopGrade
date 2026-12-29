import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from "prom-client";

const globalForMetrics = globalThis as unknown as {
  __shopgradeRegistry?: Registry;
};

function createRegistry(): Registry {
  const registry = new Registry();
  registry.setDefaultLabels({ service: "shopgrade" });
  collectDefaultMetrics({ register: registry, prefix: "shopgrade_" });
  return registry;
}

export const metricsRegistry: Registry =
  globalForMetrics.__shopgradeRegistry ?? createRegistry();
globalForMetrics.__shopgradeRegistry = metricsRegistry;

function counter(name: string, help: string, labelNames: string[]): Counter<string> {
  const existing = metricsRegistry.getSingleMetric(name);
  if (existing) return existing as Counter<string>;
  return new Counter({
    name,
    help,
    labelNames,
    registers: [metricsRegistry],
  });
}

function histogram(
  name: string,
  help: string,
  labelNames: string[],
  buckets: number[],
): Histogram<string> {
  const existing = metricsRegistry.getSingleMetric(name);
  if (existing) return existing as Histogram<string>;
  return new Histogram({
    name,
    help,
    labelNames,
    buckets,
    registers: [metricsRegistry],
  });
}

function gauge(name: string, help: string, labelNames: string[] = []): Gauge<string> {
  const existing = metricsRegistry.getSingleMetric(name);
  if (existing) return existing as Gauge<string>;
  return new Gauge({
    name,
    help,
    labelNames,
    registers: [metricsRegistry],
  });
}

export const metrics = {
  httpRequests: counter(
    "shopgrade_http_requests_total",
    "Total HTTP requests handled by the app",
    ["method", "route", "status"],
  ),
  httpDuration: histogram(
    "shopgrade_http_request_duration_seconds",
    "HTTP request duration in seconds",
    ["method", "route", "status"],
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  ),
  ordersCreated: counter(
    "shopgrade_orders_created_total",
    "Orders created",
    ["status"],
  ),
  checkoutFailures: counter(
    "shopgrade_checkout_failures_total",
    "Checkout failures by reason",
    ["reason"],
  ),
  webhookEvents: counter(
    "shopgrade_webhook_events_total",
    "Payment webhook events processed",
    ["provider", "type", "result"],
  ),
  inventoryReservations: counter(
    "shopgrade_inventory_reservations_total",
    "Inventory reservation lifecycle events",
    ["action"],
  ),
  searchRequests: counter(
    "shopgrade_search_requests_total",
    "Search queries served",
    ["backend"],
  ),
  queueJobs: counter(
    "shopgrade_queue_jobs_total",
    "Background queue jobs",
    ["queue", "result"],
  ),
  dbUp: gauge("shopgrade_dependency_up", "Dependency readiness (1 up, 0 down)", [
    "dependency",
  ]),
};
