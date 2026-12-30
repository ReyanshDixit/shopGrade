import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  tone?: "default" | "tint" | "forest";
  flush?: boolean;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
}

export function Card({
  tone = "default",
  flush = false,
  title,
  description,
  actions,
  footer,
  className,
  children,
  ...rest
}: CardProps) {
  const hasHead = title !== undefined || description !== undefined || actions !== undefined;
  return (
    <div
      className={cn(
        "sg-card",
        tone === "tint" && "sg-card--tint",
        tone === "forest" && "sg-card--forest",
        flush && "sg-card--flush",
        className,
      )}
      {...rest}
    >
      {hasHead ? (
        <div className="sg-card__head">
          <div>
            {title !== undefined ? <h3 className="sg-card__title">{title}</h3> : null}
            {description !== undefined ? <p className="sg-card__desc">{description}</p> : null}
          </div>
          {actions ? <div className="sg-row">{actions}</div> : null}
        </div>
      ) : null}
      {children}
      {footer ? <div className="sg-card__foot">{footer}</div> : null}
    </div>
  );
}
