import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps } from "react";

const base =
  "inline-flex min-h-12 items-center justify-center gap-3 px-6 py-3 text-center text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export const buttonStyles = {
  solid: `${base} bg-olive text-white hover:bg-ink`,
  outline: `${base} border border-olive/35 hover:bg-olive hover:text-white`,
  pill: `${base} rounded-full bg-olive text-white hover:bg-[#292e21]`,
  pillOutline: `${base} rounded-full border border-olive/60 hover:bg-olive hover:text-white`,
  pillLight: `${base} rounded-full bg-stone text-olive hover:bg-white`,
  quiet: `${base} bg-[#e5dcc9] text-ink hover:bg-[#d9cfb9]`,
} as const;

export type ButtonVariant = keyof typeof buttonStyles;

type Common = { variant?: ButtonVariant; className?: string };

export function Button({ variant = "solid", className = "", type = "button", ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={`${buttonStyles[variant]} ${className}`} {...rest} />;
}

export function LinkButton({ variant = "solid", className = "", ...rest }: Common & ComponentProps<typeof Link>) {
  return <Link className={`${buttonStyles[variant]} ${className}`} {...rest} />;
}
