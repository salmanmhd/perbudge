import { ImageResponse } from "next/og";

// iOS home-screen icon. A file convention (not metadata.icons) so it doesn't
// replace the app/icon.svg favicon.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#10B981",
          color: "white",
          fontSize: 110,
          fontWeight: 700,
        }}
      >
        ₹
      </div>
    ),
    size
  );
}
