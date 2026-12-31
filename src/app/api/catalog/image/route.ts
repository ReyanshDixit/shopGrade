import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const querySchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  view: z.enum(["1", "2"]).default("1"),
});

const COLOUR_HEX: Record<string, { base: string; ink: string; accent: string }> = {
  white: { base: "#f5f2ea", ink: "#2b332c", accent: "#d9d2c3" },
  cream: { base: "#f4ecdc", ink: "#4a3b2a", accent: "#e2d4b8" },
  black: { base: "#e7e4df", ink: "#181b19", accent: "#c9c4ba" },
  charcoal: { base: "#e4e5e6", ink: "#2d3033", accent: "#c1c4c8" },
  navy: { base: "#e3e8f0", ink: "#1f3253", accent: "#b8c6dd" },
  "sky blue": { base: "#e3f0f7", ink: "#2b6b8f", accent: "#b9dcee" },
  teal: { base: "#e0f0ec", ink: "#1f6b62", accent: "#b2ded6" },
  "forest green": { base: "#e3ede4", ink: "#2a4d35", accent: "#b8d4bc" },
  olive: { base: "#ecebe0", ink: "#55552c", accent: "#d4d2b5" },
  sand: { base: "#f2ece0", ink: "#7a6244", accent: "#e0d2b8" },
  rust: { base: "#f7e7df", ink: "#9a4525", accent: "#ecc7b4" },
  mustard: { base: "#f8efd8", ink: "#8a6416", accent: "#ecd596" },
  lilac: { base: "#eee9f6", ink: "#5d4a86", accent: "#d5c8ec" },
  "blush pink": { base: "#f9e9e8", ink: "#9a4f5c", accent: "#efc9cc" },
  burgundy: { base: "#f2e2e4", ink: "#6e1f2c", accent: "#ddb9c0" },
  coral: { base: "#fbeae3", ink: "#b4533b", accent: "#f2c8b7" },
};

const DEFAULT_PALETTE = { base: "#eaf0e6", ink: "#23412f", accent: "#c4d7c5" };

const CATEGORY_PATHS: Record<string, { icon: string; label: string }> = {
  tops: {
    label: "Tops",
    icon: "M70 62 L100 48 L130 62 L150 82 L134 98 L122 88 L122 152 L78 152 L78 88 L66 98 L50 82 Z",
  },
  bottoms: {
    label: "Bottoms",
    icon: "M68 48 H132 L140 154 H108 L100 96 L92 154 H60 Z",
  },
  dresses: {
    label: "Dresses",
    icon: "M86 46 H114 L112 76 L148 152 H52 L88 76 Z",
  },
  outerwear: {
    label: "Outerwear",
    icon: "M68 54 L100 46 L132 54 L152 84 L136 100 L124 88 L124 152 H76 V88 L64 100 L48 84 Z M100 46 V152",
  },
  footwear: {
    label: "Footwear",
    icon: "M52 118 L72 78 L94 78 L100 104 L126 112 L148 124 V144 H52 Z",
  },
  accessories: {
    label: "Accessories",
    icon: "M68 92 H132 L140 152 H60 Z M82 92 V78 A18 18 0 0 1 118 78 V92",
  },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(" ");
}

function categoryKeyFromSlug(slug: string): string {
  const parts = slug.split("-");
  if (parts.length >= 3 && ["men", "women", "boys", "girls"].includes(parts[0]!)) {
    return parts[1]!;
  }
  return parts[0] ?? "";
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

interface ProductVisual {
  name: string;
  brand: string;
  categoryKey: string;
  colour: string;
  categoryLabel: string;
}

async function resolveVisual(slug: string): Promise<ProductVisual> {
  try {
    const product = await db().product.findUnique({
      where: { slug },
      select: {
        name: true,
        brand: true,
        category: { select: { slug: true } },
        specs: true,
      },
    });
    if (product) {
      const specs =
        product.specs && typeof product.specs === "object" && !Array.isArray(product.specs)
          ? (product.specs as Record<string, unknown>)
          : {};
      const colour = typeof specs.Colour === "string" ? specs.Colour : "natural";
      const categoryKey =
        typeof specs.Category === "string" && CATEGORY_PATHS[specs.Category.toLowerCase()]
          ? specs.Category.toLowerCase()
          : (Object.keys(CATEGORY_PATHS).find((key) => product.category.slug.endsWith(`-${key}`)) ??
            "accessories");
      return {
        name: product.name,
        brand: product.brand,
        categoryKey,
        colour,
        categoryLabel: CATEGORY_PATHS[categoryKey]!.label,
      };
    }
  } catch (error) {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      "catalog image lookup failed; rendering fallback artwork",
    );
  }
  const categoryKey = categoryKeyFromSlug(slug);
  const known = CATEGORY_PATHS[categoryKey] ? categoryKey : "accessories";
  return {
    name: titleFromSlug(slug),
    brand: "ShopGrade",
    categoryKey: known,
    colour: "natural",
    categoryLabel: CATEGORY_PATHS[known]!.label,
  };
}

function renderSvg(visual: ProductVisual, view: "1" | "2"): string {
  const palette = COLOUR_HEX[visual.colour.toLowerCase()] ?? DEFAULT_PALETTE;
  const category = CATEGORY_PATHS[visual.categoryKey] ?? CATEGORY_PATHS.accessories!;
  const accent = view === "2" ? palette.ink : palette.accent;
  const backdrop = view === "2" ? palette.base : "#ffffff";
  const titleLines = wrapText(visual.name, 26);
  const titleSvg = titleLines
    .map(
      (line, index) =>
        `<text x="200" y="${426 + index * 28}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="700" fill="${palette.ink}">${escapeXml(line)}</text>`,
    )
    .join("");
  const ornament =
    view === "2"
      ? `<circle cx="310" cy="98" r="38" fill="${palette.accent}" opacity="0.55" /><circle cx="86" cy="342" r="56" fill="${palette.accent}" opacity="0.35" />`
      : `<circle cx="200" cy="214" r="124" fill="${palette.base}" /><circle cx="200" cy="214" r="136" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="6 10" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500" role="img" aria-label="${escapeXml(visual.name)}">
  <rect width="400" height="500" fill="${backdrop}"/>
  ${ornament}
  <rect x="18" y="18" width="364" height="464" rx="24" fill="none" stroke="${accent}" stroke-width="1.5"/>
  <g transform="translate(200 208) scale(${view === "2" ? 1.18 : 1.1}) translate(-100 -100)" fill="${palette.ink}" stroke="${palette.ink}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" opacity="${view === "2" ? "0.92" : "0.88"}">
    <path d="${category.icon}" fill="${palette.base}" stroke-width="5"/>
  </g>
  <text x="200" y="76" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="700" letter-spacing="3" fill="${palette.ink}" opacity="0.7">${escapeXml(visual.brand.toUpperCase())}</text>
  ${titleSvg}
  <text x="200" y="474" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="11" font-weight="700" letter-spacing="2.5" fill="${palette.ink}" opacity="0.6">SHOPGRADE · ${escapeXml(visual.categoryLabel.toUpperCase())} · VIEW ${view}</text>
</svg>`;
}

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    slug: request.nextUrl.searchParams.get("slug") ?? "",
    view: request.nextUrl.searchParams.get("view") ?? "1",
  });
  if (!parsed.success) {
    return new Response("Invalid image request", { status: 400 });
  }
  const visual = await resolveVisual(parsed.data.slug);
  const svg = renderSvg(visual, parsed.data.view);
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
