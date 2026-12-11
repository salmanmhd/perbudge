/** Shared parsing for the `hide` search param (comma-separated category names). */
export const HIDE_PARAM = "hide";
export const HIDE_STORAGE_KEY = "perbudge:hidden-categories";

export function parseHidden(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 50)
    ),
  ];
}

/** Case-insensitive exact-match regexes, for Mongo `$nin`. */
export function hiddenRegexes(hidden: string[]): RegExp[] {
  return hidden.map((h) => new RegExp(`^${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"));
}
