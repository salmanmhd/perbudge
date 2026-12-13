import { ImageResponse } from "next/og";
import { brandIconDataUri } from "@/lib/brand";

/**
 * PNG app icons for the web app manifest, rendered at
 * build time from the brand mark.
 */
const ICONS: Record<string, { size: number; maskable?: boolean }> = {
  "icon-192.png": { size: 192 },
  "icon-512.png": { size: 512 },
  "maskable-512.png": { size: 512, maskable: true },
};

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(ICONS).map((file) => ({ file }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const icon = ICONS[file];
  if (!icon) return new Response("Not found", { status: 404 });
  const { size, maskable } = icon;

  // Maskable icons fill the square (the OS crops them); regular ones get a rounded tile.
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img src={brandIconDataUri({ bleed: maskable })} width={size} height={size} />,
    { width: size, height: size }
  );
}
