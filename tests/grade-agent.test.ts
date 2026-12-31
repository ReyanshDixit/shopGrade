import { vi } from "vitest";
vi.mock("@prisma/client", () => ({
  Prisma: { sql: (s: TemplateStringsArray, ...v: unknown[]) => ({ s, v }), join: (v: unknown[]) => v, empty: {} },
  PrismaClient: class { $connect() {} $disconnect() {} },
}));
import { describe, expect, it } from "vitest";
import {
  GRADE_IDENTITY,
  GRADE_SYSTEM_PROMPT,
} from "@/lib/ai/grade/agent";
import {
  GRADE_TOOL_DEFINITIONS,
  GRADE_TOOL_NAMES,
  executeGradeTool,
} from "@/lib/ai/grade/tools";

describe("Grade (ShopGrade Concierge) contract", () => {
  it("has its own identity and system prompt", () => {
    expect(GRADE_IDENTITY).toEqual({ name: "Grade", title: "ShopGrade Concierge", icon: "grade" });
    expect(GRADE_SYSTEM_PROMPT).toContain("You are Grade, the ShopGrade Concierge");
    for (const name of GRADE_TOOL_NAMES) {
      expect(GRADE_SYSTEM_PROMPT).toContain(name);
    }
  });

  it("exposes exactly the six structured tools", () => {
    expect([...GRADE_TOOL_NAMES]).toEqual([
      "search_products",
      "get_product_details",
      "place_demo_order",
      "get_order_status",
      "estimate_shipping",
      "list_user_orders",
    ]);
    expect(GRADE_TOOL_DEFINITIONS.map((definition) => definition.function.name)).toEqual([
      ...GRADE_TOOL_NAMES,
    ]);
    for (const definition of GRADE_TOOL_DEFINITIONS) {
      expect(definition.type).toBe("function");
      expect(definition.function.parameters).toMatchObject({ type: "object" });
    }
  });

  it("refuses account tools for guests and rejects unknown tools", async () => {
    const context = { user: null };
    const placed = await executeGradeTool("place_demo_order", { product_id: "sgf0015", quantity: 1 }, context);
    expect(placed).toMatchObject({ ok: false, error: "Sign in to place a demo order" });

    const status = await executeGradeTool("get_order_status", { order_id: "SG-XYZ" }, context);
    expect(status).toMatchObject({ ok: false, error: "Sign in to check your order status" });

    const mine = await executeGradeTool("list_user_orders", {}, context);
    expect(mine).toMatchObject({ ok: false, error: "Sign in to view your orders" });

    const unknown = await executeGradeTool("drop_tables" as never, {}, context);
    expect(unknown).toMatchObject({ ok: false, error: "Unknown tool: drop_tables" });
  });

  it("validates tool arguments with Zod", async () => {
    const context = { user: null };
    const bad = await executeGradeTool("search_products", { query: "" }, context);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
  });
});
