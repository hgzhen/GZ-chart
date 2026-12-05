import type { VelaWorkspace } from '@luxalgo/vela/workspace';

export type TimezoneChoice = 'chart' | 'local' | 'utc';

export function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC';
  } catch {
    return 'Etc/UTC';
  }
}

export function getChartDisplayTimeZone(ws: VelaWorkspace | null): string {
  if (!ws) return getBrowserTimeZone();
  const wsAny = ws as unknown as {
    bottombar?: { displayZone?: string };
    timezone?: string;
  };
  const zone = wsAny.bottombar?.displayZone || wsAny.timezone;
  if (zone && zone !== 'exchange') {
    return zone;
  }
  return getBrowserTimeZone();
}

export function resolveJumpTimeZone(choice: TimezoneChoice, ws: VelaWorkspace | null): string {
  if (choice === 'utc') return 'Etc/UTC';
  if (choice === 'local') return getBrowserTimeZone();
  return getChartDisplayTimeZone(ws);
}

function getZoneParts(ms: number, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(new Date(ms));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

/**
 * Convert wall-clock (year, month 1..12, day, hour, minute) interpreted in `timeZone`
 * into UTC epoch milliseconds using two-pass offset refinement across DST boundaries.
 */
export function wallTimeToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') {
    return utcGuess;
  }
  try {
    const p1 = getZoneParts(utcGuess, timeZone);
    const asUtc1 = Date.UTC(p1.year, p1.month - 1, p1.day, p1.hour, p1.minute, p1.second, 0);
    const offset1 = asUtc1 - utcGuess;
    const candidate = utcGuess - offset1;

    const p2 = getZoneParts(candidate, timeZone);
    const asUtc2 = Date.UTC(p2.year, p2.month - 1, p2.day, p2.hour, p2.minute, p2.second, 0);
    const offset2 = asUtc2 - candidate;
    return utcGuess - offset2;
  } catch {
    return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
  }
}

export function epochMsToWallTime(
  ms: number,
  timeZone: string
): { dateStr: string; timeStr: string; displayStr: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  try {
    const p = getZoneParts(ms, timeZone);
    const dateStr = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
    const timeStr = `${pad(p.hour)}:${pad(p.minute)}`;
    return { dateStr, timeStr, displayStr: `${dateStr} ${timeStr}` };
  } catch {
    const d = new Date(ms);
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return { dateStr, timeStr, displayStr: `${dateStr} ${timeStr}` };
  }
}

export function formatUtcOffsetLabel(timeZone: string, atMs = Date.now()): string {
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC') return 'UTC';
  try {
    const p = getZoneParts(atMs, timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0, 0);
    const diffMin = Math.round((asUtc - Math.floor(atMs / 60_000) * 60_000) / 60_000);
    if (diffMin === 0) return 'UTC';
    const sign = diffMin > 0 ? '+' : '-';
    const abs = Math.abs(diffMin);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
  } catch {
    return timeZone;
  }
}
