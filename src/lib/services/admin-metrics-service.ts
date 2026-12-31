import { db } from "@/lib/db";
import { decimalToMinor } from "@/lib/money";
import { isMeiliConfigured, isRedisConfigured } from "@/lib/env";
import { checkRedis } from "@/lib/redis";
import { checkMeiliHealth } from "@/lib/search/meili";

export interface AdminMetrics {
  revenueMinor: number;
  ordersToday: number;
  ordersTotal: number;
  paidOrders: number;
  pendingOrders: number;
  activeProducts: number;
  draftProducts: number;
  lowStockVariants: number;
  customers: number;
  currency: string;
  services: {
    redis: boolean | null;
    search: boolean | null;
  };
  recentOrders: {
    id: string;
    orderNumber: string;
    status: string;
    totalMinor: number;
    currency: string;
    customerEmail: string;
    customerName: string | null;
    createdAt: string;
    itemCount: number;
  }[];
}

const LOW_STOCK_THRESHOLD = 5;

export async function getAdminMetrics(): Promise<AdminMetrics> {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [
    revenueAgg,
    ordersToday,
    ordersTotal,
    paidOrders,
    pendingOrders,
    activeProducts,
    draftProducts,
    lowStockVariants,
    customers,
    recentOrders,
  ] = await Promise.all([
    db().order.aggregate({
      where: { status: { in: ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] } },
      _sum: { grandTotal: true },
    }),
    db().order.count({ where: { createdAt: { gte: startOfDay } } }),
    db().order.count(),
    db().order.count({ where: { status: { in: ["PAID", "PROCESSING", "SHIPPED", "DELIVERED"] } } }),
    db().order.count({ where: { status: "PAYMENT_PENDING" } }),
    db().product.count({ where: { status: "ACTIVE" } }),
    db().product.count({ where: { status: "DRAFT" } }),
    db().$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*)::bigint AS "count"
      FROM "ProductVariant"
      WHERE "isActive" = true AND ("stock" - "reserved") <= ${LOW_STOCK_THRESHOLD}
    `,
    db().user.count({ where: { role: "CUSTOMER" } }),
    db().order.findMany({
      orderBy: { createdAt: "desc" },
      take: 6,
      include: {
        user: { select: { email: true, name: true } },
        items: { select: { quantity: true } },
      },
    }),
  ]);

  const redis = isRedisConfigured() ? await checkRedis() : null;
  const search = isMeiliConfigured() ? await checkMeiliHealth() : null;

  return {
    revenueMinor: decimalToMinor(revenueAgg._sum.grandTotal ?? 0),
    ordersToday,
    ordersTotal,
    paidOrders,
    pendingOrders,
    activeProducts,
    draftProducts,
    lowStockVariants: Number(lowStockVariants[0]?.count ?? 0),
    customers,
    currency: "INR",
    services: { redis, search },
    recentOrders: recentOrders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalMinor: decimalToMinor(order.grandTotal),
      currency: order.currency,
      customerEmail: order.email,
      customerName: order.user?.name ?? null,
      createdAt: order.createdAt.toISOString(),
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    })),
  };
}
