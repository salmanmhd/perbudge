import { ImageResponse } from "next/og";
import { brandIconDataUri } from "@/lib/brand";

// iOS home-screen icon. A file convention (not metadata.icons) so it doesn't
// replace the app/icon.svg favicon.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    // Full bleed: iOS rounds the corners itself.
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img src={brandIconDataUri({ bleed: true })} width={size.width} height={size.height} />,
    size
  );
}
