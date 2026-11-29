import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from "react";

type Variant = "primary" | "accent" | "outline" | "ghost";
type Size = "sm" | "md" | "lg";

const variantClasses: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink/90",
  accent: "bg-hellblau text-ink hover:bg-hellblau/85",
  outline: "border border-line bg-surface text-ink hover:border-ink",
  ghost: "bg-transparent text-ink hover:bg-surface-soft",
};

const sizeClasses: Record<Size, string> = {
  sm: "min-h-9 px-4 text-sm",
  md: "min-h-11 px-5 text-sm",
  lg: "min-h-12 px-6 text-base",
};

type ButtonLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; variant?: Variant; size?: Size };
type ButtonElementProps = ButtonHTMLAttributes<HTMLButtonElement> & { href?: never; variant?: Variant; size?: Size };
export type ButtonProps = ButtonLinkProps | ButtonElementProps;

function buttonClassName(variant: Variant, size: Size, className = "") {
  return `inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${variantClasses[variant]} ${sizeClasses[size]} ${className}`.trim();
}

export function Button(props: ButtonProps) {
  const { variant = "primary", size = "md", className, ...rest } = props;
  const classes = buttonClassName(variant, size, className);
  if ("href" in props && props.href) return <a {...rest as AnchorHTMLAttributes<HTMLAnchorElement>} href={props.href} className={classes} />;
  return <button {...rest as ButtonHTMLAttributes<HTMLButtonElement>} className={classes} />;
}
