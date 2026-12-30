import { clampScore } from "@shopgrade/core";
import { cn } from "./cn";

export interface ScoreRingProps {
  score: number;
  label?: string;
  size?: "md" | "sm";
  className?: string;
}

function toneFor(score: number): "pass" | "warn" | "fail" {
  if (score >= 80) return "pass";
  if (score >= 50) return "warn";
  return "fail";
}

export function ScoreRing({ score, label = "Overall score", size = "md", className }: ScoreRingProps) {
  const value = clampScore(score);
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 100);
  return (
    <div
      className={cn("sg-ring", size === "sm" && "sg-ring--sm", className)}
      data-tone={toneFor(value)}
      role="img"
      aria-label={`${label}: ${Math.round(value)} out of 100`}
    >
      <svg className="sg-ring__svg" viewBox="0 0 188 188" aria-hidden="true" focusable="false">
        <circle className="sg-ring__track" cx="94" cy="94" r={radius} />
        <circle
          className="sg-ring__value"
          cx="94"
          cy="94"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="sg-ring__center" aria-hidden="true">
        <span className="sg-ring__score">
          {Math.round(value)}
          <small>/100</small>
        </span>
        <span className="sg-ring__label">{label}</span>
      </div>
    </div>
  );
}
