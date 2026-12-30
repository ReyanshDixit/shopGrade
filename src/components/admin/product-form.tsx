"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ImagePlus, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { apiFetch } from "@/lib/api-client";
import { formatMinor } from "@/lib/money";
import type { CatalogSource } from "@prisma/client";

export interface AdminProductImage {
  id: string;
  url: string;
  alt: string;
  status: string;
  width: number;
  height: number;
  position: number;
}

export interface AdminProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  brand: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  catalogSource: CatalogSource;
  categoryId: string;
  categoryName: string;
  tags: string[];
  basePriceMinor: number;
  currency: string;
  rating: number;
  reviewCount: number;
  sellerId: string | null;
  createdAt: string;
  updatedAt: string;
  images: AdminProductImage[];
  variants: {
    id: string;
    sku: string;
    name: string;
    priceMinor: number;
    compareAtPriceMinor: number | null;
    stock: number;
    reserved: number;
    isActive: boolean;
    attributes: Record<string, string>;
  }[];
}

interface CategoryOption {
  id: string;
  name: string;
  slug: string;
}

interface AdminProductResponse {
  id: string;
  slug: string;
  status: string;
}

const ACCEPTED_IMAGE_TYPES = "image/jpeg,image/png,image/webp,image/avif";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function ProductForm({
  mode,
  product,
  categories,
}: {
  mode: "create" | "edit";
  product?: AdminProductDetail;
  categories: CategoryOption[];
}) {
  const router = useRouter();
  const defaultVariant = product?.variants[0];
  const initialCompareAt =
    defaultVariant?.compareAtPriceMinor !== null && defaultVariant?.compareAtPriceMinor !== undefined
      ? String(defaultVariant.compareAtPriceMinor / 100)
      : "";

  const [form, setForm] = useState({
    name: product?.name ?? "",
    slug: product?.slug ?? "",
    description: product?.description ?? "",
    brand: product?.brand ?? "",
    categoryId: product?.categoryId ?? categories[0]?.id ?? "",
    status: product?.status ?? "DRAFT",
    catalogSource: product?.catalogSource ?? ("DEMO" as CatalogSource),
    tags: product?.tags.join(", ") ?? "",
    price: product ? String(product.basePriceMinor / 100) : "",
    compareAtPrice: initialCompareAt,
    stock: defaultVariant ? String(defaultVariant.stock) : "0",
    sku: defaultVariant?.sku ?? "",
    weightGrams: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [images, setImages] = useState<AdminProductImage[]>(product?.images ?? []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setImages(product?.images ?? []);
  }, [product?.images]);

  const hasPendingImages = images.some(
    (image) => image.status === "PENDING" || image.status === "PROCESSING",
  );

  useEffect(() => {
    if (!hasPendingImages) return;
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      if (ticks > 12) {
        window.clearInterval(timer);
        return;
      }
      router.refresh();
    }, 3_500);
    return () => window.clearInterval(timer);
  }, [hasPendingImages, router]);

  function setField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function buildPayload(): Record<string, unknown> {
    const tags = form.tags
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 10);
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim(),
      brand: form.brand.trim(),
      categoryId: form.categoryId,
      status: form.status,
      catalogSource: form.catalogSource,
      tags,
      price: Number(form.price),
      stock: Number(form.stock),
      sku: form.sku.trim().toUpperCase(),
    };
    if (form.slug.trim()) payload.slug = form.slug.trim().toLowerCase();
    if (form.weightGrams.trim() !== "") payload.weightGrams = Number(form.weightGrams);
    if (mode === "create") {
      if (form.compareAtPrice.trim() !== "") payload.compareAtPrice = Number(form.compareAtPrice);
    } else {
      payload.compareAtPrice = form.compareAtPrice.trim() === "" ? null : Number(form.compareAtPrice);
    }
    return payload;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!form.categoryId) {
      setError("Select a category for this product.");
      return;
    }
    if (!Number.isFinite(Number(form.price)) || Number(form.price) <= 0) {
      setError("Enter a valid selling price.");
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload();
      if (mode === "create") {
        const result = await apiFetch<{ product: AdminProductResponse }>("/api/admin/products", {
          method: "POST",
          json: payload,
        });
        toast.success("Product created");
        router.push(`/admin/products/${result.product.id}`);
        router.refresh();
      } else if (product) {
        await apiFetch<{ product: AdminProductResponse }>(`/api/admin/products/${product.id}`, {
          method: "PATCH",
          json: payload,
        });
        toast.success("Product saved");
        router.refresh();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save product";
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function uploadFiles(files: FileList | null) {
    if (!product || !files || files.length === 0) return;
    setUploading(true);
    let uploaded = 0;
    try {
      for (const file of Array.from(files).slice(0, 6)) {
        if (!ACCEPTED_IMAGE_TYPES.split(",").includes(file.type)) {
          toast.error(`${file.name}: use JPEG, PNG, WebP or AVIF`);
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          toast.error(`${file.name}: images must be 8 MB or smaller`);
          continue;
        }
        const presign = await apiFetch<{
          uploadUrl: string;
          key: string;
          headers: Record<string, string>;
        }>(`/api/admin/products/${product.id}/images/presign`, {
          method: "POST",
          json: { contentType: file.type, size: file.size },
        });
        const put = await fetch(presign.uploadUrl, {
          method: "PUT",
          headers: presign.headers,
          body: file,
        });
        if (!put.ok) {
          throw new Error(`Storage rejected ${file.name} (status ${put.status})`);
        }
        await apiFetch(`/api/admin/products/${product.id}/images/finalize`, {
          method: "POST",
          json: { key: presign.key, alt: `${product.name} — ${file.name.replace(/\.[^.]+$/, "")}` },
        });
        uploaded += 1;
      }
      if (uploaded > 0) {
        toast.success(`${uploaded} image${uploaded === 1 ? "" : "s"} uploaded — processing now`);
        router.refresh();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Image upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/admin/products"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-moss hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to products
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.035em]">
            {mode === "create" ? "New product" : product?.name}
          </h1>
          {product ? (
            <Badge tone={product.status === "ACTIVE" ? "green" : product.status === "DRAFT" ? "amber" : "neutral"}>
              {product.status}
            </Badge>
          ) : null}
          {product ? (
            <Badge tone={product.catalogSource === "SUPPLIER" ? "green" : "amber"}>
              {product.catalogSource === "DEMO"
                ? "Simulation"
                : product.catalogSource === "SUPPLIER"
                  ? "Supplier data"
                  : "Unverified"}
            </Badge>
          ) : null}
        </div>
        {product ? (
          <p className="mt-1 text-sm text-muted">
            {product.categoryName} · Updated{" "}
            {new Date(product.updatedAt).toLocaleString("en-IN", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted">
            Create a listing, then upload images on the next screen.
          </p>
        )}
      </div>

      <form onSubmit={submit} className="grid items-start gap-6 xl:grid-cols-[1.5fr_1fr]">
        <div className="flex flex-col gap-6">
          <section className="rounded-[28px] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">Basics</h2>
            {error ? (
              <div role="alert" className="mt-4 rounded-2xl bg-[#f9dfe5] px-4 py-3 text-sm font-medium text-berry">
                {error}
              </div>
            ) : null}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Input
                  label="Product name"
                  required
                  minLength={2}
                  maxLength={200}
                  value={form.name}
                  onChange={(event) => setField("name", event.target.value)}
                />
              </div>
              <Input
                label="Slug (optional)"
                hint={
                  mode === "create"
                    ? "Leave blank to generate a unique slug automatically."
                    : "Changing the slug breaks existing links."
                }
                placeholder="e.g. cotton-oversized-tee"
                pattern="[a-z0-9]+(-[a-z0-9]+)*"
                value={form.slug}
                onChange={(event) => setField("slug", event.target.value)}
              />
              <Input
                label="Brand"
                required
                maxLength={80}
                value={form.brand}
                onChange={(event) => setField("brand", event.target.value)}
              />
              <div className="sm:col-span-2">
                <Textarea
                  label="Description"
                  required
                  minLength={10}
                  maxLength={10000}
                  rows={6}
                  value={form.description}
                  onChange={(event) => setField("description", event.target.value)}
                />
              </div>
              <Input
                label="Tags / collections"
                hint="Comma separated, lowercase (e.g. deal, bestseller, new)."
                value={form.tags}
                onChange={(event) => setField("tags", event.target.value)}
              />
              <Select
                label="Status"
                value={form.status}
                onChange={(event) =>
                  setField("status", event.target.value as typeof form.status)
                }
              >
                <option value="DRAFT">Draft — hidden from storefront</option>
                <option value="ACTIVE">Active — visible in catalog and search</option>
                <option value="ARCHIVED">Archived — hidden from storefront</option>
              </Select>
              <Select
                label="Catalog source"
                hint="Demo and supplier listings can be purchased with simulated or verified data. Unverified listings stay visible only to admins."
                value={form.catalogSource}
                onChange={(event) =>
                  setField("catalogSource", event.target.value as typeof form.catalogSource)
                }
              >
                <option value="DEMO">Demo listing — dataset-backed, simulated INR price</option>
                <option value="UNVERIFIED">Unverified — not for sale</option>
                <option value="SUPPLIER">Supplier data — verified feed</option>
              </Select>
            </div>
          </section>

          {mode === "edit" && product ? (
            <section className="rounded-[28px] bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold tracking-[-0.025em]">Images</h2>
                  <p className="mt-0.5 text-xs text-muted">
                    JPEG, PNG, WebP or AVIF · up to 8 MB · resized to WebP and AVIF automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="Refresh images"
                    onClick={() => router.refresh()}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    size="sm"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    )}
                    {uploading ? "Uploading..." : "Upload images"}
                  </Button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_IMAGE_TYPES}
                    multiple
                    className="sr-only"
                    onChange={(event) => void uploadFiles(event.target.files)}
                  />
                </div>
              </div>

              {images.length === 0 ? (
                <div className="mt-5 rounded-[20px] bg-cream px-5 py-8 text-center text-sm text-muted">
                  No images yet. The storefront shows a brand monogram until the first image is
                  processed.
                </div>
              ) : (
                <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
                  {images.map((image) => (
                    <li key={image.id} className="flex flex-col gap-2">
                      <div className="relative aspect-square overflow-hidden rounded-[20px] bg-sand">
                        {image.status === "READY" && image.url ? (
                          // eslint-disable-next-line @next/next/no-img-element -- uploaded media and dataset images live on S3/remote hosts configured at runtime
                          <img
                            src={image.url}
                            alt={image.alt}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-xs font-semibold text-muted">
                            {image.status === "FAILED" ? (
                              <span className="text-berry">Processing failed</span>
                            ) : (
                              <>
                                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                                {image.status === "PENDING" ? "Queued" : "Processing"}
                              </>
                            )}
                          </div>
                        )}
                        <span className="absolute left-2 top-2">
                          <Badge
                            tone={
                              image.status === "READY"
                                ? "green"
                                : image.status === "FAILED"
                                  ? "red"
                                  : "amber"
                            }
                          >
                            {image.status}
                          </Badge>
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted">{image.alt}</p>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-4 text-xs text-muted">
                Position 0 is used as the primary image. New uploads are appended with position 10.
              </p>
            </section>
          ) : null}
        </div>

        <aside className="flex flex-col gap-6 xl:sticky xl:top-6">
          <section className="rounded-[28px] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">Organisation</h2>
            <div className="mt-4">
              <Select
                label="Category"
                required
                value={form.categoryId}
                onChange={(event) => setField("categoryId", event.target.value)}
              >
                {categories.length === 0 ? <option value="">No categories available</option> : null}
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </div>
          </section>

          <section className="rounded-[28px] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold tracking-[-0.025em]">Pricing &amp; stock</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Input
                label="Selling price (₹)"
                type="number"
                required
                min={0.01}
                step="0.01"
                value={form.price}
                onChange={(event) => setField("price", event.target.value)}
              />
              <Input
                label="Compare-at price (₹)"
                type="number"
                min={0}
                step="0.01"
                placeholder="Optional"
                hint="Shown struck through when higher than price."
                value={form.compareAtPrice}
                onChange={(event) => setField("compareAtPrice", event.target.value)}
              />
              <Input
                label="Total stock"
                type="number"
                required
                min={defaultVariant?.reserved ?? 0}
                step="1"
                hint={
                  defaultVariant && defaultVariant.reserved > 0
                    ? `${defaultVariant.reserved} units are reserved by open orders.`
                    : "Physical units available to sell."
                }
                value={form.stock}
                onChange={(event) => setField("stock", event.target.value)}
              />
              <Input
                label="SKU"
                required
                placeholder="SG-ABC-001"
                pattern="[A-Za-z0-9][A-Za-z0-9-]{2,39}"
                hint="Uppercase letters, numbers and hyphens."
                value={form.sku}
                onChange={(event) => setField("sku", event.target.value)}
              />
              <Input
                label={mode === "edit" ? "Weight in grams (optional)" : "Weight in grams"}
                type="number"
                min={0}
                step="1"
                placeholder={mode === "edit" ? "Leave blank to keep current" : "0"}
                value={form.weightGrams}
                onChange={(event) => setField("weightGrams", event.target.value)}
              />
            </div>
            {product && product.basePriceMinor > 0 ? (
              <p className="mt-4 rounded-2xl bg-cream px-4 py-3 text-xs text-muted">
                Current storefront price:{" "}
                <strong className="text-ink">{formatMinor(product.basePriceMinor, product.currency)}</strong>
                {defaultVariant ? ` · ${defaultVariant.name} variant` : ""}
              </p>
            ) : null}
          </section>

          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="lg" disabled={saving} className="flex-1">
              {saving ? "Saving..." : mode === "create" ? "Create product" : "Save changes"}
            </Button>
            <Link
              href="/admin/products"
              className="inline-flex h-13 items-center justify-center rounded-[28px] bg-white px-6 text-base font-semibold text-ink transition-colors hover:bg-sand"
            >
              Cancel
            </Link>
          </div>
        </aside>
      </form>
    </div>
  );
}
