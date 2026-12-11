import { ImageResponse } from "next/og";

/**
 * PNG app icons for the web app manifest and iOS home screen, rendered at
 * build time from the brand mark (emerald tile with ₹).
 */
const ICONS: Record<string, { size: number; maskable?: boolean }> = {
  "icon-192.png": { size: 192 },
  "icon-512.png": { size: 512 },
  "maskable-512.png": { size: 512, maskable: true },
  "apple-touch-icon.png": { size: 180, maskable: true },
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
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: maskable ? "#10B981" : "transparent",
        }}
      >
        <div
          style={{
            width: maskable ? "100%" : "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#10B981",
            borderRadius: maskable ? 0 : size * 0.22,
            color: "white",
            fontSize: size * (maskable ? 0.46 : 0.6),
            fontWeight: 700,
          }}
        >
          ₹
        </div>
      </div>
    ),
    { width: size, height: size }
  );
}
