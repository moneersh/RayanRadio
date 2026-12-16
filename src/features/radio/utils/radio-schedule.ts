export interface RadioScheduleEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  type: string;
  recurrence: string;
}

export type ScheduleRange = "today" | "week";

const text = (value: unknown, limit: number): string => typeof value === "string" || typeof value === "number"
  ? String(value).replace(/\0/g, "").trim().slice(0, limit) : "";

export function parseRadioSchedule(value: unknown): RadioScheduleEvent[] {
  if (!Array.isArray(value) || value.length > 1000) return [];
  const events: RadioScheduleEvent[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    const id = text(source.id ?? source.event_id, 80);
    const title = text(source.title, 300);
    const start = text(source.start, 60);
    const end = text(source.end, 60);
    if (!id || !title || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))) continue;
    events.push({
      id,
      title,
      start,
      end,
      type: text(source.type, 40),
      recurrence: text(source.recurrence, 40),
    });
  }
  return events.sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
}

function damascusDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Damascus",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function scheduleQueryRange(range: ScheduleRange, now = new Date()) {
  const start = damascusDateKey(now);
  const startDate = new Date(`${start}T00:00:00Z`);
  const days = range === "today" ? 1 : 7;
  const endDate = new Date(startDate.getTime() + days * 86400000);
  return {
    start,
    end: endDate.toISOString().slice(0, 10),
  };
}

export function scheduleQueryDays(range: ScheduleRange, now = new Date()) {
  const query = scheduleQueryRange(range, now);
  const start = new Date(`${query.start}T00:00:00Z`);
  const end = new Date(`${query.end}T00:00:00Z`);
  const count = Math.round((end.getTime() - start.getTime()) / 86400000);
  return Array.from({ length: count }, (_value, index) => {
    const dayStart = new Date(start.getTime() + index * 86400000);
    const dayEnd = new Date(dayStart.getTime() + 86400000);
    return {
      start: dayStart.toISOString().slice(0, 10),
      end: dayEnd.toISOString().slice(0, 10),
    };
  });
}

export function scheduleDateKey(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? damascusDateKey(date) : "";
}
