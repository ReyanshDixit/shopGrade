import { cn } from "./cn";
import { IconGauge } from "./icons";

export interface LogoProps {
  light?: boolean;
  compact?: boolean;
  className?: string;
}

export function Logo({ light = false, compact = false, className }: LogoProps) {
  return (
    <span className={cn("sg-logo", light && "sg-logo--light", className)}>
      <span className="sg-logo__mark" aria-hidden="true">
        <IconGauge />
      </span>
      {compact ? <span className="sg-sr-only">ShopGrade</span> : <span>ShopGrade</span>}
    </span>
  );
}
