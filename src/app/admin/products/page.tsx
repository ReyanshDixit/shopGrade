import type { Metadata } from "next";
import { AdminProducts } from "@/components/admin/admin-products";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Products" };

export default async function AdminProductsPage() {
  await requirePageRole(["ADMIN", "SELLER"], "/admin/products");
  return <AdminProducts />;
}
