import { expect, it } from "vitest";
import { assertSafeSeedTarget } from "@/lib/catalog/seed-safety";

it("allows known local PostgreSQL hosts", () => {
  expect(() =>
    assertSafeSeedTarget({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/shopgrade",
    }),
  ).not.toThrow();
  expect(() =>
    assertSafeSeedTarget({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@postgres:5432/shopgrade",
    }),
  ).not.toThrow();
});

it("blocks production and non-local databases unless explicitly opted in", () => {
  expect(() =>
    assertSafeSeedTarget({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/shopgrade",
    }),
  ).toThrow("disabled in production");
  expect(() =>
    assertSafeSeedTarget({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@database.example/shopgrade",
    }),
  ).toThrow("Refusing to seed a non-local database");
  expect(() =>
    assertSafeSeedTarget({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@database.example/shopgrade",
      SEED_ALLOW_REMOTE_DATABASE: "true",
    }),
  ).not.toThrow();
});
