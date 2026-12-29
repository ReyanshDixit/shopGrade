import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductForm, type AdminProductDetail } from "@/components/admin/product-form";
import { requirePageRole } from "@/lib/auth/session";
import { getAdminProduct, getCategoryOptions } from "@/lib/services/product-service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requirePageRole(["ADMIN", "SELLER"], `/admin/products/${id}`);
  const [product, categories] = await Promise.all([
    getAdminProduct(id, user.role === "SELLER" ? user.id : undefined).catch(() => null),
    getCategoryOptions().catch(() => []),
  ]);
  if (!product) notFound();

  return (
    <ProductForm
      mode="edit"
      product={JSON.parse(JSON.stringify(product)) as AdminProductDetail}
      categories={categories}
    />
  );
}
