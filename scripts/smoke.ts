import "dotenv/config";

const BASE_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

interface StepResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: StepResult[] = [];
let cookieJar = "";

function storeCookies(response: Response): void {
  const cookies = response.headers.getSetCookie?.() ?? [];
  const jar = new Map<string, string>();
  for (const part of cookieJar.split("; ").filter(Boolean)) {
    const [name, ...rest] = part.split("=");
    if (name) jar.set(name, rest.join("="));
  }
  for (const cookie of cookies) {
    const [pair] = cookie.split(";");
    if (!pair) continue;
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!value) jar.delete(name);
    else jar.set(name, value);
  }
  cookieJar = [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function request(
  path: string,
  init?: RequestInit,
): Promise<{ response: Response; json: unknown }> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    redirect: "manual",
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(cookieJar ? { cookie: cookieJar } : {}),
      ...(init?.headers ?? {}),
    },
  });
  storeCookies(response);
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { response, json };
}

function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
}

async function main(): Promise<void> {
  console.log(`ShopGrade smoke test against ${BASE_URL}\n`);

  try {
    const live = await request("/api/health/live");
    record("health.live", live.response.status === 200, `HTTP ${live.response.status}`);
  } catch (error) {
    record("health.live", false, error instanceof Error ? error.message : String(error));
    finish();
    return;
  }

  const health = await request("/api/health");
  const healthJson = health.json as { status?: string; checks?: Record<string, unknown> } | null;
  record(
    "health.ready",
    health.response.status === 200 && healthJson?.status === "ok",
    `HTTP ${health.response.status} ${JSON.stringify(healthJson?.checks ?? {})}`,
  );

  const list = await request("/api/products?limit=3");
  const listJson = list.json as {
    products?: { slug: string; name: string; id: string }[];
    total?: number;
    backend?: string;
  } | null;
  const products = listJson?.products ?? [];
  record(
    "products.list",
    list.response.status === 200 && Array.isArray(products),
    `HTTP ${list.response.status}, total=${listJson?.total ?? "?"}, backend=${listJson?.backend ?? "?"}`,
  );

  if (products.length === 0) {
    record("catalog.seeded", false, "No products returned; run pnpm db:seed before smoke testing");
    finish();
    return;
  }

  const first = products[0]!;
  type SmokeVariant = { id: string; inStock: boolean; available: number };
  type SmokeProductDetail = { product?: { name: string; variants: SmokeVariant[] } };
  let detailJson: SmokeProductDetail | null = null;
  let detailStatus = 0;
  let variant: SmokeVariant | undefined;
  for (const candidate of products.slice(0, 6)) {
    const detail = await request(`/api/products/${encodeURIComponent(candidate.slug)}`);
    const parsed = detail.json as SmokeProductDetail | null;
    detailStatus = detail.response.status;
    detailJson = parsed;
    variant = parsed?.product?.variants.find(
      (item: SmokeVariant) => item.inStock && item.available >= 2,
    );
    if (variant) break;
  }
  record(
    "products.detail",
    detailStatus === 200 && Boolean(variant),
    `HTTP ${detailStatus}, ${detailJson?.product?.variants.length ?? 0} variants, available=${variant?.available ?? 0}`,
  );

  const term = first.name.split(" ").slice(0, 2).join(" ");
  const search = await request(`/api/search/products?q=${encodeURIComponent(term)}`);
  const searchJson = search.json as { results?: unknown[] } | null;
  record(
    "search.typeahead",
    search.response.status === 200 && Array.isArray(searchJson?.results),
    `HTTP ${search.response.status}, results=${searchJson?.results?.length ?? 0} for "${term}"`,
  );

  const cart = await request("/api/cart");
  const cartJson = cart.json as { cart?: { itemCount: number } } | null;
  record(
    "cart.get",
    cart.response.status === 200 && Boolean(cartJson?.cart),
    `HTTP ${cart.response.status}, items=${cartJson?.cart?.itemCount ?? "?"}, cookie=${cookieJar.includes("sg_cart=") ? "set" : "none"}`,
  );

  if (variant) {
    const added = await request("/api/cart/items", {
      method: "POST",
      body: JSON.stringify({ variantId: variant.id, quantity: 1 }),
    });
    const addedJson = added.json as { cart?: { itemCount: number; items: { id: string }[] } } | null;
    const item = addedJson?.cart?.items.find((entry) => entry.id) ?? null;
    record(
      "cart.add",
      (added.response.status === 200 || added.response.status === 201) && item !== null,
      `HTTP ${added.response.status}, itemCount=${addedJson?.cart?.itemCount ?? "?"}`,
    );

    if (item) {
      const updated = await request(`/api/cart/items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: 2 }),
      });
      const updatedJson = updated.json as { cart?: { items: { id: string; quantity: number }[] } } | null;
      const quantity = updatedJson?.cart?.items.find((entry) => entry.id === item.id)?.quantity;
      record("cart.update", updated.response.status === 200 && quantity === 2, `HTTP ${updated.response.status}, quantity=${quantity}`);

      const removed = await request(`/api/cart/items/${item.id}`, { method: "DELETE" });
      const removedJson = removed.json as { cart?: { items: { id: string }[] } } | null;
      record(
        "cart.remove",
        removed.response.status === 200 && !removedJson?.cart?.items.some((entry) => entry.id === item.id),
        `HTTP ${removed.response.status}`,
      );
    }
  }

  const unauthorized = await request("/api/orders");
  record("orders.authGuard", unauthorized.response.status === 401, `HTTP ${unauthorized.response.status}`);

  finish();
}

function finish(): void {
  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Smoke test crashed:", error);
  process.exitCode = 1;
});
