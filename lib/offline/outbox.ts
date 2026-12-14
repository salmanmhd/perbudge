/**
 * Entries made without a connection, kept on this device until they can be
 * uploaded. public/offline.html reads and writes the same keys: change both.
 */
const OUTBOX = "perbudge:outbox";
const DEVICE = "perbudge:offline";

export interface OfflineEntry {
  /** Made on the device, so sending the same entry twice saves it once. */
  id: string;
  /** Who was signed in. Never uploaded to anyone else's account. */
  owner: string;
  amount: number;
  type: "expense" | "income" | "transfer";
  category: string;
  note: string;
  paymentMode: "cash" | "credit_card";
  /** YYYY-MM-DD */
  date: string;
  accountId?: string;
  counterparty?: string;
  isRecurring?: boolean;
}

/** What the offline screen needs to know, saved while the app is online. */
export interface OfflineDevice {
  owner: string;
  categories: { expense: string[]; income: string[] };
}

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T) ?? fallback;
  } catch {
    return fallback;
  }
}

export const readOutbox = () => read<OfflineEntry[]>(OUTBOX, []);
export const readDevice = () => read<OfflineDevice | null>(DEVICE, null);
export const saveDevice = (device: OfflineDevice) => localStorage.setItem(DEVICE, JSON.stringify(device));

export const queueEntry = (entry: OfflineEntry) =>
  localStorage.setItem(OUTBOX, JSON.stringify([...readOutbox(), entry]));

export const dropEntries = (ids: string[]) =>
  localStorage.setItem(OUTBOX, JSON.stringify(readOutbox().filter((e) => !ids.includes(e.id))));

/** randomUUID needs a secure page, which a phone on the local network isn't. */
export const newEntryId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
