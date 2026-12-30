import type { CategoryScore } from "@shopgrade/core";

export interface CategoryBarsProps {
  categories: readonly CategoryScore[];
}

function metaFor(category: CategoryScore): string {
  if (category.score === null) return "Not evaluated in this mode";
  const parts: string[] = [];
  if (category.checks.passed > 0) parts.push(`${category.checks.passed} passed`);
  if (category.checks.warnings > 0) parts.push(`${category.checks.warnings} to improve`);
  if (category.checks.failed > 0) parts.push(`${category.checks.failed} failed`);
  if (category.checks.skipped > 0) parts.push(`${category.checks.skipped} skipped`);
  return parts.join(" · ");
}

export function CategoryBars({ categories }: CategoryBarsProps) {
  return (
    <div className="sg-cat-list">
      {categories.map((category) => {
        const width = category.score === null ? 0 : Math.max(4, Math.min(100, category.score));
        return (
          <div className="sg-cat" key={category.category}>
            <div className="sg-cat__head">
              <span className="sg-cat__label">{category.label}</span>
              <span className="sg-cat__score">
                {category.score === null ? "n/a" : category.score}
                <span>{Math.round(category.weight * 100)}% weight</span>
              </span>
            </div>
            <div
              className="sg-cat__track"
              role="progressbar"
              aria-label={category.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={category.score ?? undefined}
              aria-valuetext={category.score === null ? "Not evaluated" : `${category.score} out of 100`}
            >
              <div className="sg-cat__fill" data-tone={category.status} style={{ width: `${width}%` }} />
            </div>
            <div className="sg-cat__meta">{metaFor(category)}</div>
          </div>
        );
      })}
    </div>
  );
}
