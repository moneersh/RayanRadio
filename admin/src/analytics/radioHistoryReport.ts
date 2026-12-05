import { ApiError } from "../api";

export type RadioHistoryDays = 1 | 7 | 30 | 90;
export interface RadioHistoryPoint {
  at: string;
  currentListeners: number | null;
  peakListeners: number | null;
  sampleCount: number;
}
export interface RadioHistoryReport {
  source: "shoutcast";
  fetchedAt: string;
  retentionDays: 90;
  intervalMinutes: 15;
  bucketMinutes: 15 | 60;
  days: RadioHistoryDays;
  from: string;
  to: string;
  sampleCount: number;
  points: RadioHistoryPoint[];
}

const invalid = (): never => {
  throw new ApiError(502, "radio_history_invalid_response");
};
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const timestamp = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;
const measurement = (value: unknown) =>
  value === null ||
  (Number.isSafeInteger(value) &&
    Number(value) >= 0 &&
    Number(value) <= 2147483647);

/** Reject malformed history without turning an outage or missing measurement into zero. */
export function parseRadioHistory(
  value: unknown,
  days: RadioHistoryDays,
): RadioHistoryReport {
  const bucketMinutes = days <= 7 ? 15 : 60;
  if (
    !record(value) ||
    value.source !== "shoutcast" ||
    value.days !== days ||
    value.retentionDays !== 90 ||
    value.intervalMinutes !== 15 ||
    value.bucketMinutes !== bucketMinutes ||
    !timestamp(value.fetchedAt) ||
    Date.parse(value.fetchedAt) > Date.now() + 300000 ||
    !timestamp(value.from) ||
    !timestamp(value.to) ||
    Date.parse(value.from) > Date.parse(value.to) ||
    Date.parse(value.to) > Date.parse(value.fetchedAt) + 300000 ||
    Date.parse(value.to) - Date.parse(value.from) > (days + 1) * 86400000 ||
    !Number.isSafeInteger(value.sampleCount) ||
    Number(value.sampleCount) < 0 ||
    Number(value.sampleCount) > 8641 ||
    !Array.isArray(value.points) ||
    value.points.length > (days * 1440) / bucketMinutes + 2
  )
    return invalid();
  let previous = -Infinity;
  let samples = 0;
  const points = value.points.map((item) => {
    if (
      !record(item) ||
      !timestamp(item.at) ||
      Date.parse(item.at) < Date.parse(value.from as string) ||
      Date.parse(item.at) > Date.parse(value.to as string) ||
      Date.parse(item.at) <= previous ||
      Date.parse(item.at) % (bucketMinutes * 60000) !== 0 ||
      !measurement(item.currentListeners) ||
      !measurement(item.peakListeners) ||
      !Number.isSafeInteger(item.sampleCount) ||
      Number(item.sampleCount) < 0 ||
      Number(item.sampleCount) > bucketMinutes / 15 ||
      (item.sampleCount === 0) !==
        (item.currentListeners === null && item.peakListeners === null)
    )
      return invalid();
    previous = Date.parse(item.at);
    samples += Number(item.sampleCount);
    return {
      at: item.at,
      currentListeners: item.currentListeners as number | null,
      peakListeners: item.peakListeners as number | null,
      sampleCount: Number(item.sampleCount),
    };
  });
  if (samples !== value.sampleCount) return invalid();
  return {
    source: "shoutcast",
    fetchedAt: value.fetchedAt,
    retentionDays: 90,
    intervalMinutes: 15,
    bucketMinutes,
    days,
    from: value.from,
    to: value.to,
    sampleCount: Number(value.sampleCount),
    points,
  };
}
