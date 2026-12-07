/**
 * NSE trading clock, in India time whatever the visitor's own time zone.
 * Regular session 09:15–15:30 IST, Monday to Friday.
 *
 * Holidays aren't hard-coded: during session hours, if the feed's newest
 * print is from an earlier day (or stale by more than 20 minutes), the
 * market is treated as closed today.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const OPEN_MIN = 9 * 60 + 15;
const CLOSE_MIN = 15 * 60 + 30;
const STALE_MS = 20 * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "07-Dec-2026 15:40" or "07-Dec-2026 15:40:05" (IST) → epoch ms, else null */
export function parseNseTime(s: string | null | undefined): number | null {
  const m = s?.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const month = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  if (month < 0) return null;
  return Date.UTC(+m[3], month, +m[1], +m[4], +m[5], +(m[6] ?? 0)) - IST_OFFSET_MS;
}

/** India-time calendar parts of an instant */
function ist(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth(),
    d: d.getUTCDate(),
    dow: d.getUTCDay(),
    min: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

/** epoch ms of hh:mm IST on the India-time date that is `days` after `ms`'s date */
function istAt(ms: number, days: number, minutes: number): number {
  const p = ist(ms);
  return Date.UTC(p.y, p.m, p.d + days, 0, minutes) - IST_OFFSET_MS;
}

export type MarketPhase = 'open' | 'pre-open' | 'closed' | 'holiday';

export interface MarketStatus {
  phase: MarketPhase;
  /** next open or close, epoch ms */
  next: number;
  /** what `next` is */
  nextIs: 'open' | 'close';
  /** "Monday" when the next open isn't today or tomorrow, else "today" / "tomorrow" */
  nextDay: string;
}

function nextOpen(now: number, skipToday: boolean): number {
  for (let k = skipToday ? 1 : 0; k < 8; k++) {
    const at = istAt(now, k, OPEN_MIN);
    const dow = ist(at).dow;
    if (dow !== 0 && dow !== 6 && at > now) return at;
  }
  return istAt(now, 1, OPEN_MIN);
}

function dayWord(now: number, at: number): string {
  const a = ist(now);
  const b = ist(at);
  const diff = Math.round((Date.UTC(b.y, b.m, b.d) - Date.UTC(a.y, a.m, a.d)) / 86_400_000);
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : DAYS[b.dow];
}

export function marketStatus(now: number, lastPrint: number | null): MarketStatus {
  const p = ist(now);
  const weekday = p.dow !== 0 && p.dow !== 6;
  const closeToday = istAt(now, 0, CLOSE_MIN);

  if (weekday && p.min >= OPEN_MIN && p.min < CLOSE_MIN) {
    // in session hours: trust the feed to tell us about holidays
    const printDay = lastPrint !== null ? ist(lastPrint) : null;
    const printedToday = printDay !== null && printDay.y === p.y && printDay.m === p.m && printDay.d === p.d;
    const settled = p.min >= OPEN_MIN + 20; // give the feed 20 minutes after the bell
    if (lastPrint !== null && settled && (!printedToday || now - lastPrint > STALE_MS)) {
      const at = nextOpen(now, true);
      return { phase: printedToday ? 'closed' : 'holiday', next: at, nextIs: 'open', nextDay: dayWord(now, at) };
    }
    return { phase: 'open', next: closeToday, nextIs: 'close', nextDay: 'today' };
  }
  if (weekday && p.min >= 9 * 60 && p.min < OPEN_MIN) {
    const at = istAt(now, 0, OPEN_MIN);
    return { phase: 'pre-open', next: at, nextIs: 'open', nextDay: 'today' };
  }
  const at = nextOpen(now, false);
  return { phase: 'closed', next: at, nextIs: 'open', nextDay: dayWord(now, at) };
}

/** 8_100_000 → "2h 15m"; under a minute → "under a minute"; days for long gaps */
export function formatCountdown(ms: number): string {
  if (ms < 60_000) return 'under a minute';
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** seconds since → "just now" / "12s ago" / "3 min ago" */
export function formatAgo(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}
