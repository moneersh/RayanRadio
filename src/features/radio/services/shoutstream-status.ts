export interface ShoutstreamStatusData {
  nowPlaying: string;
  serverName: string;
  coverArt: string;
  connections: number;
  bitrate: string;
  format: string;
  trackHistory: readonly string[];
}

const text = (value: unknown, limit: number): string => typeof value === "string"
  ? value.replace(/\0/g, "").trim().slice(0, limit) : "";
const safeHttpsUrl = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "broadcast.shoutstream.co.uk"
      || url.username || url.password) return "";
    return url.href;
  } catch { return ""; }
};

export function parseShoutstreamStatus(value: unknown): ShoutstreamStatusData | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (data.status !== true) return null;
  const nowPlaying = text(data.nowplaying, 300);
  const serverName = text(data.servername, 120);
  if (!nowPlaying || !serverName) return null;
  const connections = typeof data.connections === "number" && Number.isSafeInteger(data.connections) && data.connections >= 0
    ? data.connections : 0;
  const trackHistory = Array.isArray(data.trackhistory)
    ? data.trackhistory.map(item => text(item, 300)).filter(Boolean).slice(0, 5) : [];
  return {
    nowPlaying,
    serverName,
    coverArt: safeHttpsUrl(data.coverart),
    connections,
    bitrate: text(data.bitrate, 24),
    format: text(data.format, 40),
    trackHistory,
  };
}
