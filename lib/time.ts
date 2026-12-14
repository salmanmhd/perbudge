/**
 * India-time calendar boundaries. The server runs in UTC, so plain
 * `new Date(y, m, d)` puts "today" and "this month" 5.5 hours late.
 */
export const IST_TIMEZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** IST wall-clock fields of an instant (month is 0-based). */
export function istParts(d: Date = new Date()) {
  const s = new Date(d.getTime() + IST_OFFSET_MS);
  const year = s.getUTCFullYear();
  const month = s.getUTCMonth();
  return {
    year,
    month,
    day: s.getUTCDate(),
    weekday: s.getUTCDay(),
    daysInMonth: new Date(Date.UTC(year, month + 1, 0)).getUTCDate(),
  };
}

/** IST midnight of y/m/d as a real instant. Overflowing values roll over. */
export function istMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
}

/** Start of the IST month, `offset` months from the one containing `now`. */
export function istMonthStart(offset = 0, now: Date = new Date()): Date {
  const { year, month } = istParts(now);
  return istMidnight(year, month + offset, 1);
}

/** Start of the IST day, `offset` days from the one containing `now`. */
export function istDayStart(offset = 0, now: Date = new Date()): Date {
  const { year, month, day } = istParts(now);
  return istMidnight(year, month, day + offset);
}

/** The instants that open and close the India days `from` to `to` ("YYYY-MM-DD"). */
export function istRange(from: string, to: string): { from: Date; to: Date } {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return { from: istMidnight(fy, fm - 1, fd), to: new Date(istMidnight(ty, tm - 1, td + 1).getTime() - 1) };
}

/** "YYYY-MM-DD" in India time. */
export function istDateKey(d: Date = new Date()): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
