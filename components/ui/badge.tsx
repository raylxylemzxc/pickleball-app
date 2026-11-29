import type { HTMLAttributes } from "react";

type BadgeTone = "neutral" | "accent" | "success";
const toneClasses: Record<BadgeTone, string> = {
  neutral: "bg-surface-soft text-hellblau-deep",
  accent: "bg-hellblau text-ink",
  success: "bg-success-soft text-success",
};

export function Badge({ tone = "neutral", className = "", ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span {...props} className={`inline-flex items-center rounded-full px-3 py-1.5 text-[11px] font-bold ${toneClasses[tone]} ${className}`.trim()} />;
}
