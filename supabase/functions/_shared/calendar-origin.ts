/** Resolve only an application origin, never the reverse-proxied API origin. */
export function calendarAppOrigin(configured: string | undefined, requestOrigin: string | null, supabaseUrl: string): string | null {
  const httpsOrigin = (value: string) => {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && (url.pathname === '/' || url.pathname === '') ? url.origin : null; }
    catch { return null; }
  };
  if (configured) return httpsOrigin(configured);
  let project: string;
  try { project = new URL(supabaseUrl).hostname.split('.')[0]; } catch { return null; }
  if (project === 'wfocvdgubvpzqiyjshrq') return 'https://plancloser.vercel.app';
  if (project === 'etkbcgbhseyivfzjbdwu' && requestOrigin) {
    const origin = httpsOrigin(requestOrigin);
    if (origin && /^https:\/\/plancloser-[a-z0-9]+-fahd47rs-projects\.vercel\.app$/.test(origin)) return origin;
  }
  return null;
}
