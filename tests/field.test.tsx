import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Select } from "@/components/ui/field";

it("connects select hints and errors to the control for assistive technology", () => {
  const hintMarkup = renderToStaticMarkup(
    createElement(
      Select,
      { id: "sort", label: "Sort", hint: "Choose an order" },
      createElement("option", { value: "newest" }, "Newest"),
    ),
  );
  expect(hintMarkup).toContain('aria-describedby="sort-hint"');
  expect(hintMarkup).toContain('id="sort-hint"');

  const errorMarkup = renderToStaticMarkup(
    createElement(
      Select,
      { id: "status", label: "Status", error: "Select a status" },
      createElement("option", { value: "draft" }, "Draft"),
    ),
  );
  expect(errorMarkup).toContain('aria-describedby="status-error"');
  expect(errorMarkup).toContain('id="status-error"');
});
