/**
 * Notes an AI app writes into Perbudge: insights, suggestions, summaries. Plain
 * text only, bounded in size and number, and kept apart from the user's records:
 * saving one never changes a transaction.
 *
 * Not a "use server" module: it takes a userId, so it must not be client-callable.
 */
import type mongoose from "mongoose";
import AiNote, { type AiNoteKind } from "@/lib/models/ai-note";

type Id = mongoose.Types.ObjectId;

const MAX_ACTIVE = 40;
export const NOTE_KINDS: AiNoteKind[] = ["insight", "suggestion", "summary"];

export interface NoteView {
  id: string;
  kind: AiNoteKind;
  title: string;
  body: string;
  period?: string;
  createdAt: string;
}

/** Strips control characters and markup-looking tags; the page shows it as plain text. */
const clean = (s: string, max: number) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .trim()
    .slice(0, max);

export async function saveNote(
  userId: Id,
  args: { title: string; body: string; kind?: AiNoteKind; period?: string; requestId?: string; clientId?: string }
): Promise<{ ok: true; id: string; duplicate?: boolean } | { ok: false; error: string }> {
  const title = clean(args.title ?? "", 90);
  const body = clean(args.body ?? "", 1500);
  if (!title) return { ok: false, error: "Give the note a short title." };
  if (body.length < 10) return { ok: false, error: "Write the note itself, at least a sentence." };
  const kind = NOTE_KINDS.includes(args.kind as AiNoteKind) ? (args.kind as AiNoteKind) : "insight";

  const requestId = args.requestId ? args.requestId.slice(0, 60) : undefined;
  if (requestId) {
    const done = await AiNote.findOne({ userId, requestId }).select("_id").lean();
    if (done) return { ok: true, id: String(done._id), duplicate: true };
  }

  const note = await AiNote.create({
    userId,
    kind,
    title,
    body,
    period: args.period ? clean(args.period, 40) : undefined,
    clientId: args.clientId?.slice(0, 80),
    requestId,
  });

  // Keep the page readable: the oldest notes are put away once there are too many.
  const old = await AiNote.find({ userId, dismissed: false }).sort({ createdAt: -1 }).skip(MAX_ACTIVE).select("_id").lean();
  if (old.length) await AiNote.updateMany({ _id: { $in: old.map((o) => o._id) } }, { $set: { dismissed: true } });
  return { ok: true, id: String(note._id) };
}

export async function listNotes(userId: Id, limit = 20): Promise<NoteView[]> {
  const rows = await AiNote.find({ userId, dismissed: false }).sort({ createdAt: -1 }).limit(Math.min(Math.max(limit, 1), 50)).lean();
  return rows.map((n) => ({ id: String(n._id), kind: n.kind, title: n.title, body: n.body, period: n.period, createdAt: n.createdAt.toISOString() }));
}

export async function dismissNote(userId: Id, id: string) {
  const res = await AiNote.updateOne({ _id: id, userId }, { $set: { dismissed: true } });
  return res.matchedCount > 0;
}
