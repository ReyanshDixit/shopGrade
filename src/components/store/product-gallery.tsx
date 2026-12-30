"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { SafeImage } from "@/components/store/safe-image";

export function ProductGallery({
  images,
  name,
}: {
  images: { id: string; url: string; alt: string }[];
  name: string;
}) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    setActive(0);
  }, [images]);
  const current = images[active] ?? images[0];

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-square overflow-hidden rounded-2xl border border-[#e6e1d6] bg-white p-5 sm:p-8">
        <SafeImage
          key={current?.id ?? "empty"}
          src={current?.url}
          alt={current?.alt || name}
          loading="eager"
          fetchPriority="high"
          className="h-full w-full object-contain"
        />
      </div>
      {images.length > 1 ? (
        <div className="flex flex-wrap gap-2.5" role="group" aria-label="Product images">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              aria-pressed={index === active}
              aria-label={`Show image ${index + 1}: ${image.alt || name}`}
              onClick={() => setActive(index)}
              className={cn(
                "h-20 w-20 overflow-hidden rounded-xl border bg-white p-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2",
                index === active
                  ? "border-forest ring-1 ring-forest"
                  : "border-[#e6e1d6] opacity-80 hover:opacity-100",
              )}
            >
              <SafeImage src={image.url} alt="" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
