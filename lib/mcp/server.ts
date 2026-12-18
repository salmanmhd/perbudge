import { isClerkAuthInfo } from "@clerk/mcp-tools/next";
import { z } from "zod";
import * as tools from "@/lib/mcp/tools";

type Server = {
  registerTool: (name: string, config: Record<string, unknown>, cb: (...a: never[]) => unknown) => unknown;
};

const text = (data: unknown, isError = false) => ({
  content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data) }],
  ...(isError ? { isError: true } : {}),
});

/** Runs a tool for the signed-in user. Errors the user can act on are returned, not thrown. */
async function run(ctx: { http?: { authInfo?: unknown } } | undefined, fn: (userId: Awaited<ReturnType<typeof tools.userIdForClerk>>, clientId?: string) => Promise<unknown>) {
  const authInfo = ctx?.http?.authInfo as Parameters<typeof isClerkAuthInfo>[0];
  if (!isClerkAuthInfo(authInfo)) return text("Not signed in.", true);
  try {
    const userId = await tools.userIdForClerk(authInfo.extra.userId);
    return text(await fn(userId, authInfo.clientId));
  } catch (error) {
    if (error instanceof tools.ToolError) return text(error.message, true);
    console.error("MCP tool failed:", error);
    return text("Something went wrong on the server. Try again.", true);
  }
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const READ = { readOnlyHint: true, openWorldHint: false } as const;

/** Registers everything an AI can do: reads, add_transaction, and two linked payments. */
export function registerPerbudgeTools(server: Server) {
  const reg = server.registerTool.bind(server) as (name: string, config: Record<string, unknown>, cb: (args: never, ctx: never) => unknown) => unknown;
  const tool = <S extends z.ZodType>(
    name: string,
    description: string,
    schema: S,
    annotations: Record<string, unknown>,
    fn: (userId: Awaited<ReturnType<typeof tools.userIdForClerk>>, args: z.infer<S>, clientId?: string) => Promise<unknown>
  ) =>
    reg(name, { description, inputSchema: schema, annotations }, ((args: z.infer<S>, ctx: { http?: { authInfo?: unknown } }) =>
      run(ctx, (userId, clientId) => fn(userId, args, clientId))) as never);

  tool(
    "list_categories",
    "The user's expense and income category names. Use these exact names with add_transaction.",
    z.object({}),
    READ,
    (u) => tools.listCategories(u)
  );

  tool(
    "list_transactions",
    "Search the user's transactions. Defaults to the last 30 days, newest first. Returns the rows plus totals for everything that matched, not only the rows returned. Amounts are in rupees.",
    z.object({
      from: date.optional().describe("First day, YYYY-MM-DD (India time)"),
      to: date.optional().describe("Last day, YYYY-MM-DD"),
      type: z.enum(["expense", "income", "transfer"]).optional(),
      category: z.string().optional().describe("Exact category name"),
      search: z.string().optional().describe("Text in the note or the payee, e.g. milk"),
      card: z.string().optional().describe("Credit card name, last 4 digits, or cc for the default card"),
      limit: z.number().int().min(1).max(100).optional().describe("Rows to return, default 25"),
      offset: z.number().int().min(0).optional().describe("Skip this many rows, for the next page"),
    }),
    READ,
    (u, a) => tools.listTransactions(u, a)
  );

  tool(
    "get_summary",
    "Income, spending, savings rate, top categories, top payees and the biggest expenses for a period, compared with the period before. Use this for analysis instead of adding up rows yourself.",
    z.object({
      period: z.enum(["today", "yesterday", "last_7_days", "last_30_days", "this_month", "last_month", "this_year"]).optional().describe("Default this_month"),
      from: date.optional().describe("With to, a custom range instead of period"),
      to: date.optional(),
    }),
    READ,
    (u, a) => tools.getSummary(u, a)
  );

  tool("get_budget", "Monthly income, planned outflows and category limits with how much of each is used this month.", z.object({}), READ, (u) => tools.getBudget(u));

  tool(
    "get_cards",
    "Credit cards with limit, spend this cycle, EMI balance held on the card, share of the limit in use (staying under 30% protects the credit score), free credit and days to the due date.",
    z.object({}),
    READ,
    (u) => tools.getCards(u)
  );

  tool("get_loans", "Loans and EMIs: monthly amount, EMIs left, what is still to pay, and whether it is charged to a credit card.", z.object({}), READ, (u) => tools.getLoans(u));

  tool("get_insights", "The warnings and observations Perbudge shows on its Insights page.", z.object({}), READ, (u) => tools.getInsights(u));

  tool(
    "save_insight",
    "Save a note for the user in Perbudge: an insight, a suggestion or a short summary you worked out from their records. It appears on their Insights page under 'From your AI'. Plain text only, one idea per note, with the figures it rests on. Do not save more than a few at a time, and do not repeat one already saved (see list_saved_insights). It changes no transactions.",
    z.object({
      title: z.string().max(90).describe("A short headline, e.g. Food is up 22% on last month"),
      body: z.string().min(10).max(1500).describe("The note: what you found, the numbers behind it, and what the user could do"),
      kind: z.enum(["insight", "suggestion", "summary"]).optional().describe("Default insight"),
      period: z.string().max(40).optional().describe("What it covers, e.g. November 2026"),
      requestId: z.string().max(60).optional().describe("A unique id so a retry does not save it twice"),
    }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    (u, a, clientId) => tools.saveInsight(u, a, clientId)
  );

  tool(
    "list_saved_insights",
    "The notes already saved on the user's Insights page, newest first. Check this before saving a new one.",
    z.object({ limit: z.number().int().min(1).max(50).optional() }),
    READ,
    (u, a) => tools.savedInsights(u, a.limit)
  );

  tool(
    "delete_saved_insight",
    "Put away one saved note by its id (from list_saved_insights), for example one you wrote that is now out of date. Only notes saved this way can be removed; it never touches transactions.",
    z.object({ id: z.string().describe("The note's id") }),
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    (u, a) => tools.removeInsight(u, a.id)
  );

  tool(
    "get_bills",
    "The user's recurring monthly bills (rent, subscriptions, fees) with when each is next due and whether it is paid this month, plus everything falling due in the next 14 days across bills, EMIs, card bills and money owed.",
    z.object({}),
    READ,
    (u) => tools.getBills(u)
  );

  tool(
    "mark_bill_paid",
    "Record that a recurring bill was paid this month: adds a dated expense linked to the bill. It refuses a second payment in the same month unless force is true. Ask the user first if unsure.",
    z.object({
      bill: z.string().describe("Bill name from get_bills"),
      amount: z.number().positive().optional().describe("Rupees; default the bill's amount"),
      date: date.optional().describe("YYYY-MM-DD, default today"),
      force: z.boolean().optional(),
      requestId: z.string().max(60).optional(),
    }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    (u, a) => tools.markBill(u, a)
  );

  tool(
    "record_emi_payment",
    "Record that an EMI was paid: adds a dated expense linked to the loan and moves the loan forward. Ask the user which loan and the amount if unclear. It refuses a second payment in the same month unless force is true, and a requestId prevents duplicates.",
    z.object({
      loan: z.string().describe("Loan name from get_loans"),
      amount: z.number().positive().optional().describe("Rupees; default the loan's EMI"),
      date: date.optional().describe("YYYY-MM-DD, default today"),
      force: z.boolean().optional().describe("Record another payment even though one exists this month"),
      requestId: z.string().max(60).optional(),
    }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    (u, a) => tools.recordEmi(u, a)
  );

  tool(
    "record_card_bill_payment",
    "Record a payment made towards a credit card's bill. It lowers what the card owes and is not counted as spending. Amount defaults to what is still to pay this cycle (see get_cards).",
    z.object({
      card: z.string().describe("Card name, last 4 digits, or cc for the default card"),
      amount: z.number().positive().optional().describe("Rupees; default the amount still to pay this cycle"),
      date: date.optional().describe("YYYY-MM-DD, default today"),
      requestId: z.string().max(60).optional(),
    }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    (u, a) => tools.recordCardBill(u, a)
  );

  tool(
    "add_transaction",
    "Add one expense or income for the user. Ask the user before adding if anything is unclear. The category must be one from list_categories. Entries are marked as added by AI so the user can find them. Pass a requestId so a retry does not add it twice.",
    z.object({
      amount: z.number().positive().describe("Rupees"),
      type: z.enum(["expense", "income"]).optional().describe("Default expense"),
      category: z.string().describe("A name from list_categories"),
      note: z.string().describe("Short description, e.g. Milk"),
      date: date.optional().describe("YYYY-MM-DD, default today"),
      card: z.string().optional().describe("Credit card name or last 4 digits, if paid by card; cc is the default card"),
      counterparty: z.string().optional().describe("Who it was paid to or received from"),
      requestId: z.string().max(60).optional().describe("A unique id for this entry; the same id again does not add a duplicate"),
    }),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    (u, a) => tools.addTransaction(u, a)
  );
}
