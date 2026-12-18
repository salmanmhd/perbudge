import { clerkInstrumentHandler, clerkInstrumentServer } from "@clerk/mcp-tools/next";
import { createMcpHandler } from "mcp-handler";
import { mcpAuthOptions } from "@/lib/mcp";
import { registerPerbudgeTools } from "@/lib/mcp/server";

export const maxDuration = 30;

const handler = createMcpHandler(
  (server) => {
    // Before the tools are registered, so Clerk can see each call.
    clerkInstrumentServer(server);
    registerPerbudgeTools(server as never);
  },
  {
    serverInfo: { name: "Perbudge", version: "1.0.0" },
    instructions:
      "Perbudge is the user's personal money tracker for India. Amounts are in rupees (INR) and dates are India time (YYYY-MM-DD). " +
      "For analysis use get_summary, get_cards and get_budget rather than adding rows up yourself. " +
      "add_transaction writes to the user's real records: confirm amount, category and date with the user first, use a category from list_categories, and send a requestId.",
  }
);

const authedHandler = clerkInstrumentHandler(handler, mcpAuthOptions);

export { authedHandler as GET, authedHandler as POST, authedHandler as DELETE };
