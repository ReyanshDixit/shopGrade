import Link from "next/link";
import { AlertTriangle, ArrowUpRight, IndianRupee, Package, ReceiptText, Users } from "lucide-react";
import { Badge, orderStatusTone } from "@/components/ui/badge";
import { requirePageRole } from "@/lib/auth/session";
import { getAdminMetrics, type AdminMetrics } from "@/lib/services/admin-metrics-service";
import { formatMinor } from "@/lib/money";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

async function loadMetrics(): Promise<AdminMetrics | null> {
  try {
    return await getAdminMetrics();
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "admin metrics could not be loaded",
    );
    return null;
  }
}

export default async function AdminOverviewPage() {
  await requirePageRole(["ADMIN"], "/admin");
  const metrics = await loadMetrics();

  if (!metrics) {
    return (
      <div className="rounded-[28px] bg-white p-8">
        <h1 className="font-display text-2xl font-bold tracking-[-0.03em]">Dashboard unavailable</h1>
        <p className="mt-2 text-sm text-muted">
          The database could not be reached. Check DATABASE_URL and run migrations, then refresh.
        </p>
      </div>
    );
  }

  const cards = [
    {
      label: "Paid revenue",
      value: formatMinor(metrics.revenueMinor, metrics.currency),
      hint: `${metrics.paidOrders.toLocaleString("en-IN")} paid orders`,
      icon: IndianRupee,
    },
    {
      label: "Orders today",
      value: metrics.ordersToday.toLocaleString("en-IN"),
      hint: `${metrics.ordersTotal.toLocaleString("en-IN")} lifetime`,
      icon: ReceiptText,
    },
    {
      label: "Active products",
      value: metrics.activeProducts.toLocaleString("en-IN"),
      hint: `${metrics.draftProducts.toLocaleString("en-IN")} drafts`,
      icon: Package,
    },
    {
      label: "Customers",
      value: metrics.customers.toLocaleString("en-IN"),
      hint: `${metrics.pendingOrders.toLocaleString("en-IN")} awaiting payment`,
      icon: Users,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-moss">Overview</p>
          <h1 className="mt-1 font-display text-3xl font-extrabold tracking-[-0.035em]">
            Store performance
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge tone={metrics.services.redis === null ? "neutral" : metrics.services.redis ? "green" : "red"}>
            Redis: {metrics.services.redis === null ? "not configured" : metrics.services.redis ? "up" : "down"}
          </Badge>
          <Badge tone={metrics.services.search === null ? "neutral" : metrics.services.search ? "green" : "amber"}>
            Meilisearch:{" "}
            {metrics.services.search === null
              ? "fallback mode"
              : metrics.services.search
                ? "up"
                : "down"}
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-[28px] bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{card.label}</p>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-moss">
                <card.icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            <p className="mt-3 font-display text-3xl font-extrabold tracking-[-0.035em]">
              {card.value}
            </p>
            <p className="mt-1 text-xs text-muted">{card.hint}</p>
          </div>
        ))}
      </div>

      {metrics.lowStockVariants > 0 ? (
        <div className="flex items-center gap-3 rounded-[24px] bg-[#fbefd2] px-5 py-4 text-sm font-medium text-[#6d4a0d]">
          <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p>
            {metrics.lowStockVariants.toLocaleString("en-IN")} active variant
            {metrics.lowStockVariants === 1 ? " has" : "s have"} 5 or fewer units available.
          </p>
        </div>
      ) : null}

      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold tracking-[-0.025em]">Recent orders</h2>
          <Link
            href="/admin/orders"
            className="inline-flex items-center gap-1 text-sm font-semibold text-moss hover:underline"
          >
            View all
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        {metrics.recentOrders.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No orders have been placed yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.08em] text-muted">
                  <th className="pb-3 font-semibold">Order</th>
                  <th className="pb-3 font-semibold">Customer</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 text-right font-semibold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {metrics.recentOrders.map((order) => (
                  <tr key={order.id}>
                    <td className="py-3">
                      <p className="font-semibold">{order.orderNumber}</p>
                      <p className="text-xs text-muted">
                        {new Date(order.createdAt).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </td>
                    <td className="py-3">
                      <p className="font-medium">{order.customerName ?? "Guest customer"}</p>
                      <p className="text-xs text-muted">{order.customerEmail}</p>
                    </td>
                    <td className="py-3">
                      <Badge tone={orderStatusTone(order.status)}>
                        {order.status.replaceAll("_", " ")}
                      </Badge>
                    </td>
                    <td className="py-3 text-right font-semibold">
                      {formatMinor(order.totalMinor, order.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
