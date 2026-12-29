import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProductGallery } from "@/components/store/product-gallery";

it("uses native button semantics for image thumbnails", () => {
  const markup = renderToStaticMarkup(
    createElement(ProductGallery, {
      name: "Sample product",
      images: [
        { id: "image-1", url: "/one.webp", alt: "Front" },
        { id: "image-2", url: "/two.webp", alt: "Back" },
      ],
    }),
  );

  expect(markup).toContain('role="group" aria-label="Product images"');
  expect(markup).toContain('aria-pressed="true"');
  expect(markup).not.toContain('role="tablist"');
});
