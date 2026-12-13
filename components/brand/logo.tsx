import { BRAND_MINT, BRAND_TEAL } from "@/lib/brand";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="13" fill={BRAND_TEAL} />
      <rect x="13" y="11" width="8.5" height="26" rx="4.25" fill="#fff" />
      <path d="M24 11H25A10.5 10.5 0 0 1 25 32H24Z" fill={BRAND_MINT} />
    </svg>
  );
}
