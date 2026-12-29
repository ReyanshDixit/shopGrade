"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

export function ProductGallery({
  images,
  name,
}: {
  images: { id: string; url: string; alt: string }[];
  name: string;
}) {
  const [active, setActive] = useState(0);
  const current = images[active] ?? images[0];

  return (
    <div className="flex flex-col gap-4">
      <div className="relative aspect-square overflow-hidden rounded-[32px] bg-sand">
        {current ? (
          <img
            src={current.url}
            alt={current.alt || name}
            className="h-full w-full object-cover"
            decoding="async"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center font-display text-5xl font-bold text-muted/40">
            {name.slice(0, 2).toUpperCase()}
          </div>
        )}
      </div>
      {images.length > 1 ? (
        <div className="grid grid-cols-5 gap-3" role="tablist" aria-label="Product images">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-label={`Show image ${index + 1}: ${image.alt || name}`}
              onClick={() => setActive(index)}
              className={cn(
                "aspect-square overflow-hidden rounded-2xl bg-sand transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
                index === active
                  ? "ring-2 ring-forest ring-offset-2 ring-offset-cream"
                  : "opacity-75 hover:opacity-100",
              )}
            >
              <img
                src={image.url}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
