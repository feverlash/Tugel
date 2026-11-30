export function formatStopwatch(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, "0")).join(":");
}

export function formatCompactDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  }
  if (mins > 0) {
    return `${mins}m`;
  }
  if (safe > 0) {
    return `${safe}s`;
  }
  return "0m";
}

export function formatTimeOfDay(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatDateShort(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function daysAgoDateStr(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseClockParts(
  timeInput: string
): { hh: number; mm: number; ss: number | null } | null {
  const match = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(timeInput.trim());
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  const ss = match[3] !== undefined ? Number(match[3]) : null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || (ss !== null && (ss < 0 || ss > 59))) {
    return null;
  }
  return { hh, mm, ss };
}

export function applyTimeOfDay(baseUnixSeconds: number, timeInput: string): number | null {
  const parsed = parseClockParts(timeInput);
  if (!parsed) return null;

  const d = new Date(baseUnixSeconds * 1000);
  const ss =
    parsed.ss !== null
      ? parsed.ss
      : d.getHours() === parsed.hh && d.getMinutes() === parsed.mm
        ? d.getSeconds()
        : 0;
  d.setHours(parsed.hh, parsed.mm, ss, 0);
  return Math.floor(d.getTime() / 1000);
}

export function parseDateTimeLocalToUnix(dateStr: string, timeInput: string): number | null {
  const dMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const parsed = parseClockParts(timeInput);
  if (!dMatch || !parsed) return null;
  const d = new Date(
    Number(dMatch[1]),
    Number(dMatch[2]) - 1,
    Number(dMatch[3]),
    parsed.hh,
    parsed.mm,
    parsed.ss ?? 0,
    0
  );
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor(d.getTime() / 1000);
}

export type EditedTimeRangeResult =
  | {
      ok: true;
      startTs: number;
      endTs: number | null;
      previewDurationSeconds: number;
    }
  | {
      ok: false;
      error: string;
    };

export function resolveEditedTimeRange(
  baseStartTs: number,
  baseEndTs: number | null,
  startInput: string,
  endInput: string,
  nowUnixSeconds: number = Math.floor(Date.now() / 1000)
): EditedTimeRangeResult {
  const nextStart = applyTimeOfDay(baseStartTs, startInput);
  if (nextStart === null) {
    return { ok: false, error: "Invalid start time (use HH:MM or HH.MM)." };
  }

  let nextEnd: number | null = baseEndTs;
  if (baseEndTs !== null) {
    if (!endInput.trim()) {
      return { ok: false, error: "End time is required." };
    }
    const parsedEnd = applyTimeOfDay(baseEndTs, endInput);
    if (parsedEnd === null) {
      return { ok: false, error: "Invalid end time (use HH:MM or HH.MM)." };
    }
    if (parsedEnd < nextStart) {
      return { ok: false, error: "End time cannot be earlier than start time." };
    }
    nextEnd = parsedEnd;
  }

  const previewDurationSeconds =
    nextEnd !== null
      ? Math.max(0, nextEnd - nextStart)
      : Math.max(0, nowUnixSeconds - nextStart);

  return {
    ok: true,
    startTs: nextStart,
    endTs: nextEnd,
    previewDurationSeconds,
  };
}
