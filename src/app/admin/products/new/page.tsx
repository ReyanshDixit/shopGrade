import type { Metadata } from "next";
import { ProductForm } from "@/components/admin/product-form";
import { requirePageRole } from "@/lib/auth/session";
import { getCategoryOptions } from "@/lib/services/product-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "New product" };

export default async function NewProductPage() {
  await requirePageRole(["ADMIN", "SELLER"], "/admin/products/new");
  let categories: { id: string; name: string; slug: string }[] = [];
  try {
    categories = await getCategoryOptions();
  } catch {
    categories = [];
  }
  return <ProductForm mode="create" categories={categories} />;
}
