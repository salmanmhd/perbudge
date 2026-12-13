/** The "Split P": a solid stem and a separate half-disc bowl. */
export const BRAND_TEAL = "#1F6B60";
export const BRAND_MINT = "#8FE3C8";

/** Full tile as SVG markup, for generated PNG icons. `bleed` fills the square for maskable icons. */
export function brandIconSvg({ bleed = false }: { bleed?: boolean } = {}) {
  const mark = `<rect x="13" y="11" width="8.5" height="26" rx="4.25" fill="#fff"/><path d="M24 11H25A10.5 10.5 0 0 1 25 32H24Z" fill="${BRAND_MINT}"/>`;
  const body = bleed ? `<g transform="translate(5.3 5.3) scale(0.78)">${mark}</g>` : mark;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="${bleed ? 0 : 13}" fill="${BRAND_TEAL}"/>${body}</svg>`;
}

export function brandIconDataUri(options?: { bleed?: boolean }) {
  return `data:image/svg+xml;base64,${Buffer.from(brandIconSvg(options)).toString("base64")}`;
}
