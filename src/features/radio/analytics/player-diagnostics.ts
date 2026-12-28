export type PlayerDiagnosticLevel = "info" | "warn" | "error";

export type PlayerDiagnosticEventName =
  | "playback-attempt"
  | "playback-started"
  | "playback-paused"
  | "playback-failed"
  | "buffering"
  | "interruption"
  | "recovery-scheduled"
  | "recovery-succeeded"
  | "recovery-exhausted";

export type PlayerDiagnosticValue = string | number | boolean | null;

export interface PlayerDiagnosticEvent {
  timestamp: string;
  event: PlayerDiagnosticEventName;
  level: PlayerDiagnosticLevel;
  details: Readonly<Record<string, PlayerDiagnosticValue>>;
}

export interface PlayerDiagnosticsOptions {
  /** Keep a bounded in-memory history for inspection and tests. */
  limit?: number;
  /** Structured events are sent to the browser console unless log is false. */
  log?: boolean;
  onRecord?: (event: PlayerDiagnosticEvent) => void;
}

const DEFAULT_HISTORY_LIMIT = 60;
const MAX_HISTORY_LIMIT = 200;
const MAX_STRING_LENGTH = 160;

const loggingEnabledByDefault = () => {
  try {
    return import.meta.env.MODE !== "test";
  } catch {
    return true;
  }
};

const normalizeDetails = (details: Record<string, PlayerDiagnosticValue>) => {
  const normalized: Record<string, PlayerDiagnosticValue> = {};
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === "string") normalized[key] = value.slice(0, MAX_STRING_LENGTH);
    else if (typeof value === "number" && Number.isFinite(value)) normalized[key] = value;
    else if (typeof value === "boolean" || value === null) normalized[key] = value;
  }
  return Object.freeze(normalized);
};

/**
 * Bounded, privacy-safe playback diagnostics. Events contain only technical
 * state, never listener data, track names, artwork addresses or credentials.
 */
export function createPlayerDiagnostics(options: PlayerDiagnosticsOptions = {}) {
  const limit = Math.max(
    1,
    Math.min(MAX_HISTORY_LIMIT, Math.trunc(options.limit ?? DEFAULT_HISTORY_LIMIT)),
  );
  const entries: PlayerDiagnosticEvent[] = [];
  const shouldLog = options.log ?? loggingEnabledByDefault();

  const write = (entry: PlayerDiagnosticEvent) => {
    if (!shouldLog) return;
    try {
      // A complete line survives copied Safari/Chrome logs without requiring
      // expansion of a lazily inspected object in the remote console.
      const line = JSON.stringify({ timestamp: entry.timestamp, ...entry.details });
      if (entry.level === "error") console.error("[Rayan FM player]", entry.event, line);
      else if (entry.level === "warn") console.warn("[Rayan FM player]", entry.event, line);
      // eslint-disable-next-line no-console -- Structured player diagnostics are intentionally emitted to the browser console.
      else console.info("[Rayan FM player]", entry.event, line);
    } catch {
      /* Console access must never affect native playback. */
    }
  };

  const record = (
    event: PlayerDiagnosticEventName,
    level: PlayerDiagnosticLevel,
    details: Record<string, PlayerDiagnosticValue> = {},
  ): PlayerDiagnosticEvent => {
    const entry: PlayerDiagnosticEvent = Object.freeze({
      timestamp: new Date(Date.now()).toISOString(),
      event,
      level,
      details: normalizeDetails(details),
    });
    entries.push(entry);
    if (entries.length > limit) entries.splice(0, entries.length - limit);
    write(entry);
    try {
      options.onRecord?.(entry);
    } catch {
      /* An external diagnostic sink must never break playback. */
    }
    return entry;
  };

  return {
    record,
    getEntries: (): readonly PlayerDiagnosticEvent[] => entries.slice(),
  };
}
