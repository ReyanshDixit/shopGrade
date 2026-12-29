"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function PriceFilter({
  baseParams,
  minPrice,
  maxPrice,
}: {
  baseParams: Record<string, string>;
  minPrice?: number;
  maxPrice?: number;
}) {
  const router = useRouter();
  const [min, setMin] = useState(minPrice !== undefined ? String(minPrice) : "");
  const [max, setMax] = useState(maxPrice !== undefined ? String(maxPrice) : "");

  function apply(event: React.FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams(baseParams);
    const minValue = Number(min);
    const maxValue = Number(max);
    if (min.trim() !== "" && Number.isFinite(minValue) && minValue >= 0) {
      params.set("minPrice", String(minValue));
    } else {
      params.delete("minPrice");
    }
    if (max.trim() !== "" && Number.isFinite(maxValue) && maxValue >= 0) {
      params.set("maxPrice", String(maxValue));
    } else {
      params.delete("maxPrice");
    }
    params.delete("page");
    const query = params.toString();
    router.push(query ? `/products?${query}` : "/products");
  }

  return (
    <form onSubmit={apply} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <Input
          label="Min ₹"
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="0"
          value={min}
          onChange={(event) => setMin(event.target.value)}
        />
        <Input
          label="Max ₹"
          type="number"
          inputMode="numeric"
          min={0}
          placeholder="Any"
          value={max}
          onChange={(event) => setMax(event.target.value)}
        />
      </div>
      <Button type="submit" variant="primary" size="sm" className="self-start">
        Apply price
      </Button>
    </form>
  );
}
