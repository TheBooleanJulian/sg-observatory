import type { Freshness } from "@sg-observatory/shared";

const sgtClock = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const sgtDateTime = new Intl.DateTimeFormat("en-SG", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "18:54" for today (SGT), "21 Dec, 18:54" otherwise. */
export function sgt(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "—";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "—";
  const sameDay = sgtDateTime.format(t).split(",")[0] === sgtDateTime.format(now).split(",")[0];
  return sameDay ? sgtClock.format(t) : sgtDateTime.format(t);
}

/** "just now", "4 min ago", "2 h ago". */
export function ago(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "never";
  const s = Math.round((now.getTime() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return "unknown";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

/** Status colours are reserved for state and always travel with a word. */
export const FRESHNESS: Record<Freshness, { label: string; text: string; dot: string }> = {
  fresh: { label: "Fresh", text: "text-ok", dot: "bg-ok" },
  delayed: { label: "Delayed", text: "text-warn", dot: "bg-warn" },
  stale: { label: "Stale", text: "text-bad", dot: "bg-bad" },
  unavailable: { label: "Unavailable", text: "text-muted", dot: "bg-muted" },
};
