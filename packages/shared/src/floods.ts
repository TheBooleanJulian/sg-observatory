/**
 * PUB flood alerts, as carried by data.gov.sg in CAP 1.2 form (real capture: docs/samples/flood-alerts-2026-12-01.json).
 * PUB sends an "Alert" message, then a "Cancel" whose `references` name the alert it ends.
 */
export interface FloodMessage {
  identifier: string;
  msgType: string; // "Alert", "Update", "Cancel"
  observedAt: string;
  /** Identifiers of earlier messages this one updates or cancels. */
  references: string[];
  headline: string;
  description: string;
  instruction: string;
  area: string;
  severity: string;
  /** Centre of the circle the source gives. Null when it gives none: such an alert is listed, never mapped. */
  lat: number | null;
  lon: number | null;
}

export interface FloodAlertsResponse {
  fetchedAt: string;
  hours: number;
  messages: FloodMessage[];
}

/** An alert whose cancellation we never saw stops counting as active after this long. */
export const FLOOD_ALERT_MAX_HOURS = 4;

/** The alerts in force at `at`: issued by then, not yet cancelled or replaced, and not older than the limit. */
export function activeFloodAlerts(messages: FloodMessage[], at: Date): FloodMessage[] {
  const t = at.getTime();
  const seen = messages.filter((m) => Date.parse(m.observedAt) <= t);
  const ended = new Set(seen.flatMap((m) => m.references));
  return seen.filter(
    (m) => m.msgType !== "Cancel" && !ended.has(m.identifier) && t - Date.parse(m.observedAt) <= FLOOD_ALERT_MAX_HOURS * 3600_000,
  );
}
