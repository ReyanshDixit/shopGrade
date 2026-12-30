import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

export function RatingStars({
  rating,
  reviewCount,
  size = "sm",
  className,
}: {
  rating: number;
  reviewCount: number;
  size?: "sm" | "md";
  className?: string;
}) {
  if (reviewCount <= 0) {
    return (
      <p className={cn("text-xs text-muted", className)}>
        {rating > 0 ? `${rating.toFixed(1)} / 5` : "No ratings yet"}
      </p>
    );
  }
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  const starClass = size === "md" ? "h-4 w-4" : "h-3.5 w-3.5";
  return (
    <div
      className={cn("flex items-center gap-1.5", className)}
      aria-label={`Rated ${rating.toFixed(1)} out of 5 from ${reviewCount.toLocaleString("en-IN")} ratings`}
    >
      <span className="flex items-center gap-0.5" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((index) => (
          <Star
            key={index}
            className={cn(
              starClass,
              index < filled
                ? "fill-[#f0a422] text-[#f0a422]"
                : "fill-[#e7e2d7] text-[#e7e2d7]",
            )}
          />
        ))}
      </span>
      <span className="text-xs font-semibold text-ink">{rating.toFixed(1)}</span>
      <span className="text-xs text-muted">
        ({reviewCount.toLocaleString("en-IN")})
      </span>
    </div>
  );
}
