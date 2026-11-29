import type { HTMLAttributes } from "react";

export function Container({ width = "wide", className = "", ...props }: HTMLAttributes<HTMLDivElement> & { width?: "wide" | "content" }) {
  const widthClass = width === "content" ? "max-w-4xl" : "max-w-7xl";
  return <div {...props} className={`mx-auto w-full ${widthClass} px-5 sm:px-8 ${className}`.trim()} />;
}
