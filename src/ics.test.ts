import { describe, expect, it } from 'vitest';
import { buildIcs, escapeIcs, foldIcsLine } from '../supabase/functions/_shared/ics';

describe('ICS generation', () => {
  it('escapes text and removes header-injection control characters', () => {
    expect(escapeIcs('Dinner, maybe; yes\\no\r\nX-Injected: value\u0000')).toBe(
      'Dinner\\, maybe\\; yes\\\\no\\nX-Injected: value',
    );
  });

  it('folds every physical line to at most 75 UTF-8 octets', () => {
    const folded = foldIcsLine(`DESCRIPTION:${'مرحبا'.repeat(30)}`);
    for (const line of folded.split('\r\n')) {
      expect(new TextEncoder().encode(line).byteLength).toBeLessThanOrEqual(75);
    }
    expect(folded).toContain('\r\n ');
  });

  it('builds a valid CRLF calendar with escaped event fields', () => {
    const calendar = buildIcs({
      id: '11111111-1111-4111-8111-111111111111',
      title: 'Dinner, together',
      description: 'Bring friends',
      location: 'Riyadh; Center',
      startsAt: '2026-08-14T18:00:00.000Z',
      endsAt: '2026-08-14T19:30:00.000Z',
      confirmationUrl: 'https://example.com/confirmed',
      generatedAt: '2026-08-13T12:00:00.000Z',
    });
    expect(calendar).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(calendar).toContain('DTSTART:20260814T180000Z\r\n');
    expect(calendar).toContain('SUMMARY:Dinner\\, together\r\n');
    expect(calendar).toContain('LOCATION:Riyadh\\; Center\r\n');
    expect(calendar).toMatch(/END:VCALENDAR\r\n$/);
    expect(calendar.replace(/\r\n/g, '')).not.toContain('\n');
  });
});
