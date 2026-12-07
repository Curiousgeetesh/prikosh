import { describe, expect, it } from 'vitest';
import { formatAgo, formatCountdown, marketStatus, parseNseTime } from './marketClock';

/** an IST wall-clock time as epoch ms */
const IST = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h, mi) - 5.5 * 3_600_000;

describe('parseNseTime', () => {
  it('reads NSE timestamps as India time', () => {
    expect(parseNseTime('07-Dec-2026 15:40')).toBe(IST(2026, 12, 7, 15, 40));
    expect(parseNseTime('07-Dec-2026 09:15:30')).toBe(IST(2026, 12, 7, 9, 15) + 30_000);
    expect(parseNseTime(null)).toBeNull();
    expect(parseNseTime('yesterday')).toBeNull();
  });
});

describe('marketStatus (7 Dec 2026 is a Monday)', () => {
  it('open mid-session with a fresh print, counting down to 15:30', () => {
    const now = IST(2026, 12, 7, 13, 15);
    const s = marketStatus(now, now - 60_000);
    expect(s.phase).toBe('open');
    expect(s.nextIs).toBe('close');
    expect(s.next - now).toBe(2 * 3_600_000 + 15 * 60_000);
  });

  it('pre-open between 9:00 and 9:15', () => {
    const s = marketStatus(IST(2026, 12, 7, 9, 5), null);
    expect(s).toMatchObject({ phase: 'pre-open', nextIs: 'open', nextDay: 'today' });
  });

  it('after the close on Friday, next open is Monday', () => {
    const s = marketStatus(IST(2026, 12, 11, 16, 0), IST(2026, 12, 11, 15, 30));
    expect(s).toMatchObject({ phase: 'closed', nextDay: 'Monday' });
    expect(s.next).toBe(IST(2026, 12, 14, 9, 15));
  });

  it('weekday evening → opens tomorrow', () => {
    expect(marketStatus(IST(2026, 12, 7, 20, 0), null)).toMatchObject({ phase: 'closed', nextDay: 'tomorrow' });
  });

  it('a holiday: session hours but the newest print is from the previous day', () => {
    const s = marketStatus(IST(2026, 12, 8, 11, 0), IST(2026, 12, 7, 15, 30));
    expect(s).toMatchObject({ phase: 'holiday', nextIs: 'open', nextDay: 'tomorrow' });
  });

  it('does not call a holiday in the first minutes after the bell', () => {
    expect(marketStatus(IST(2026, 12, 8, 9, 20), IST(2026, 12, 7, 15, 30)).phase).toBe('open');
  });
});

describe('formatting', () => {
  it('counts down and up', () => {
    expect(formatCountdown(30_000)).toBe('under a minute');
    expect(formatCountdown(8_100_000)).toBe('2h 15m');
    expect(formatCountdown(2.6 * 86_400_000)).toBe('2d 14h');
    expect(formatAgo(2_000)).toBe('just now');
    expect(formatAgo(12_000)).toBe('12s ago');
    expect(formatAgo(180_000)).toBe('3 min ago');
  });
});
