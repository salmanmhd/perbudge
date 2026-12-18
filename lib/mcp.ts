import type { McpAuthOptions } from "@clerk/mcp-tools/next";

/**
 * The exact URL AI apps connect to. Set MCP_RESOURCE_URL to override; otherwise
 * it follows the app's own address. Not throwing when unset, so a build without
 * it still succeeds.
 */
const resourceUrl =
  process.env.MCP_RESOURCE_URL ??
  (process.env.NEXT_PUBLIC_APP_URL
    ? `${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/mcp`
    : process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/mcp`
      : "http://localhost:3000/mcp");

export const mcpAuthOptions = {
  resourceUrl,
  requiredScopes: ["profile"],
  // Nothing about the tools is shown until someone has signed in.
  discoverable: false,
} satisfies McpAuthOptions;
