import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildIcs, buildIcsCalendar } from './calendar';

describe('buildIcsCalendar', () => {
  it('builds one calendar with a VEVENT for every event', () => {
    const events = [
      {
        uid: 'engagement-1-milestone-1@hiresettle',
        title: 'Retention unlock: Acme',
        description: 'The "First payment" milestone for Acme is estimated to unlock.',
        startDate: new Date('2026-01-15T09:00:00Z'),
        url: 'https://app.hiresettle.test/dashboard/engagements/engagement-1',
      },
      {
        uid: 'engagement-2-milestone-2@hiresettle',
        title: 'Retention unlock: Globex',
        description: 'The "Final payment" milestone for Globex is estimated to unlock.',
        startDate: new Date('2026-02-20T09:00:00Z'),
        url: 'https://app.hiresettle.test/dashboard/engagements/engagement-2',
      },
    ];

    const result = buildIcsCalendar(events);

    expect(result.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(result.match(/END:VEVENT/g)).toHaveLength(2);
    expect(result).toContain('UID:engagement-1-milestone-1@hiresettle');
    expect(result).toContain('UID:engagement-2-milestone-2@hiresettle');
    expect(result).toContain('SUMMARY:Retention unlock: Acme');
    expect(result).toContain('SUMMARY:Retention unlock: Globex');
    expect(result).toContain(
      'URL:https://app.hiresettle.test/dashboard/engagements/engagement-1',
    );
    expect(result).toContain(
      'URL:https://app.hiresettle.test/dashboard/engagements/engagement-2',
    );
  });
});

describe('buildIcs', () => {
  const event = {
    title: 'Retention unlock: Acme',
    description: 'Milestone 2 unlocks today.',
    startDate: new Date('2026-01-15T09:00:00Z'),
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:34:56.789Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Split into lines and unfold RFC 5545 continuation lines. */
  function unfoldedLines(ics: string): string[] {
    return ics.replace(/\r\n /g, '').split('\r\n');
  }

  it('wraps a single event in a calendar with the required fields', () => {
    const lines = buildIcs(event).split('\r\n');

    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('PRODID:-//HireSettle//Retention Reminder//EN');
    expect(lines).toContain('CALSCALE:GREGORIAN');
    expect(lines).toContain('METHOD:PUBLISH');

    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
    expect(lines.filter((l) => l === 'END:VEVENT')).toHaveLength(1);
    for (const prop of ['UID:', 'DTSTAMP:', 'DTSTART:', 'DTEND:', 'SUMMARY:', 'DESCRIPTION:']) {
      expect(lines.some((l) => l.startsWith(prop))).toBe(true);
    }
    expect(lines).toContain('SUMMARY:Retention unlock: Acme');
    expect(lines).toContain('DESCRIPTION:Milestone 2 unlocks today.');
  });

  it('uses CRLF line endings only', () => {
    const ics = buildIcs(event);
    expect(ics).toContain('\r\n');
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('formats dates as UTC YYYYMMDDTHHmmssZ', () => {
    const lines = buildIcs(event).split('\r\n');

    expect(lines).toContain('DTSTART:20260115T090000Z');
    // Default duration is 60 minutes.
    expect(lines).toContain('DTEND:20260115T100000Z');
    // DTSTAMP is "now", with milliseconds dropped.
    expect(lines).toContain('DTSTAMP:20260101T123456Z');
  });

  it('honours a custom duration', () => {
    const lines = buildIcs({ ...event, durationMinutes: 90 }).split('\r\n');
    expect(lines).toContain('DTEND:20260115T103000Z');
  });

  it('converts non-UTC start dates to UTC', () => {
    const lines = buildIcs({
      ...event,
      startDate: new Date('2026-01-15T09:00:00+02:00'),
    }).split('\r\n');
    expect(lines).toContain('DTSTART:20260115T070000Z');
  });

  it('derives a stable UID when none is provided', () => {
    const lines = buildIcs(event).split('\r\n');
    const time = event.startDate.getTime();
    expect(lines).toContain(`UID:${time}-retention-unlock:-acme@hiresettle`);
  });

  it('uses an explicit UID when provided', () => {
    const lines = buildIcs({ ...event, uid: 'eng-1-m-2@hiresettle' }).split('\r\n');
    expect(lines).toContain('UID:eng-1-m-2@hiresettle');
  });

  it('escapes newlines in the description', () => {
    const lines = buildIcs({
      ...event,
      description: 'Line one\nLine two\nLine three',
    }).split('\r\n');

    expect(lines).toContain('DESCRIPTION:Line one\\nLine two\\nLine three');
  });

  it('folds long lines at 75 octets', () => {
    const description = 'A'.repeat(200);
    const ics = buildIcs({ ...event, description });
    const raw = ics.split('\r\n');

    for (const line of raw) expect(line.length).toBeLessThanOrEqual(75);
    const descIndex = raw.findIndex((l) => l.startsWith('DESCRIPTION:A'));
    expect(raw[descIndex + 1].startsWith(' ')).toBe(true);
    expect(unfoldedLines(ics)).toContain(`DESCRIPTION:${description}`);
  });

  it('includes the URL only when one is provided', () => {
    expect(buildIcs(event)).not.toMatch(/\r\nURL:/);

    const url = 'https://app.hiresettle.test/dashboard/engagements/engagement-1';
    expect(unfoldedLines(buildIcs({ ...event, url }))).toContain(`URL:${url}`);
  });

  it('adds a 30-minute display reminder', () => {
    const lines = buildIcs(event).split('\r\n');
    expect(lines).toContain('BEGIN:VALARM');
    expect(lines).toContain('TRIGGER:-PT30M');
    expect(lines).toContain('ACTION:DISPLAY');
    expect(lines).toContain('DESCRIPTION:Reminder: Retention unlock: Acme');
    expect(lines).toContain('END:VALARM');
  });
});
