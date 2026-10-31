import { describe, expect, it } from 'vitest';
import { calendarAppOrigin } from '../supabase/functions/_shared/calendar-origin';
describe('calendar confirmation destinations', () => {
 it('uses the production application instead of an HTTP reverse-proxy API host', () => {
  expect(calendarAppOrigin(undefined,null,'https://wfocvdgubvpzqiyjshrq.supabase.co')).toBe('https://plancloser.vercel.app');
  expect(calendarAppOrigin(undefined,'https://untrusted.example','https://wfocvdgubvpzqiyjshrq.supabase.co')).toBe('https://plancloser.vercel.app');
 });
 it('keeps staging browser downloads on an owned staging preview', () => {
  expect(calendarAppOrigin(undefined,'https://plancloser-ddfpzrxam-fahd47rs-projects.vercel.app','https://etkbcgbhseyivfzjbdwu.supabase.co')).toBe('https://plancloser-ddfpzrxam-fahd47rs-projects.vercel.app');
  expect(calendarAppOrigin(undefined,'https://attacker.vercel.app','https://etkbcgbhseyivfzjbdwu.supabase.co')).toBeNull();
  expect(calendarAppOrigin(undefined,null,'https://etkbcgbhseyivfzjbdwu.supabase.co')).toBeNull();
 });
 it.each(['http://example.com','https://example.com/?token=x','https://u:p@example.com','not-a-url'])('rejects unsafe application configuration %s', url => {
  expect(calendarAppOrigin(url,null,'https://example.supabase.co')).toBeNull();
 });
 it('supports an explicit HTTPS application origin', () => {
  expect(calendarAppOrigin('https://example.com/',null,'https://example.supabase.co')).toBe('https://example.com');
 });
});
