# Connecting an AI to Perbudge (MCP)

Perbudge runs an MCP server at `https://<your-app>/mcp`. An AI app that supports
remote MCP can sign in as you and read your money, or add an entry. Sign-in is
Clerk's OAuth: the AI sends you to the normal Perbudge sign-in, and afterwards sees
only your own data.

## One-time setup (the owner of the deployment)

1. **Clerk Dashboard** (production instance): *Agents → MCP servers → Add MCP server*.
   Enter the full URL, e.g. `https://perbudge.vercel.app/mcp`, and tick
   *Allow public clients to connect*. This turns on the audience claim and the client
   registration that Claude needs.
2. **Vercel env var** (optional but explicit): `MCP_RESOURCE_URL=https://perbudge.vercel.app/mcp`.
   Without it the URL is taken from `NEXT_PUBLIC_APP_URL`, then `VERCEL_PROJECT_PRODUCTION_URL`.
3. Redeploy, then check: `clerk agents mcp check https://perbudge.vercel.app/mcp --instance prod`
   (or use *Re-test connection* in the Clerk Dashboard).

## Connecting

- **claude.ai / Claude Desktop / phone:** Settings → Connectors → *Add custom connector*,
  paste the URL, sign in when asked.
- **Claude Code:** `claude mcp add --transport http perbudge https://perbudge.vercel.app/mcp`,
  then `/mcp` inside Claude Code to sign in.
- **ChatGPT:** add a custom MCP connector with the URL (OAuth). On some plans custom
  connectors are read-only, so `add_transaction` may be blocked.
- **Gemini:** Gemini web app → add a custom app with the URL (not available on work or
  school Google accounts).

## Tools

| Tool | What it does |
|---|---|
| `list_categories` | Category names to use when adding |
| `list_transactions` | Search by date, type, category, text or card; returns totals for everything matched |
| `get_summary` | Income, spend, savings rate, top categories and payees, biggest expenses, vs the period before |
| `get_budget` | Income, planned outflows, category limits and how much is used |
| `get_cards` | Limit, spend, EMI balance held, % used (30% line), free credit, due date |
| `get_loans` | EMIs and loans, what is left, which card they are charged to |
| `get_insights` | The warnings from the Insights page |
| `add_transaction` | Adds one expense or income. The only write. |

## Safety

- Only `add_transaction` writes. There is no edit or delete.
- Entries it adds are tagged `via-ai` and show as `addedByAi` in `list_transactions`.
- It checks the category exists, caps one amount at ₹1,00,00,000 and the date within a
  year, and a `requestId` makes a retry return the saved entry instead of adding twice.
- Every call is limited to the signed-in user's rows.
- Revoke access by removing the connector in the AI app, or the OAuth app grant in Clerk.
