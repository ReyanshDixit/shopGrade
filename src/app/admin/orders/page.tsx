import type { Metadata } from "next";
import { AdminOrders } from "@/components/admin/admin-orders";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Orders" };

export default async function AdminOrdersPage() {
  await requirePageRole(["ADMIN"], "/admin/orders");
  return <AdminOrders />;
}
