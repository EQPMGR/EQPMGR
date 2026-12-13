// Browser side of the problem log (see /api/problems). Call reportProblem()
// when a rider hits a crash, a script error or a red error message. It never
// throws, sends the same message at most once a minute, at most 20 per page
// load, and sends nothing in local development.
import { supabase } from '@/lib/supabaseClient';

export type ProblemKind = 'crash' | 'script_error' | 'error_message';

const recent = new Map<string, number>();
let sent = 0;

export function reportProblem(kind: ProblemKind, message: string | null | undefined, detail?: string | null): void {
  try {
    if (typeof window === 'undefined' || !message?.trim()) return;
    if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) && !(window as any).__reportProblemsLocally) return;
    const key = `${kind}|${message}`;
    const now = Date.now();
    if ((recent.get(key) ?? 0) > now - 60_000 || sent >= 20) return;
    recent.set(key, now);
    sent++;
    void (async () => {
      const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const token = data.session?.access_token;
      await fetch('/api/problems', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ kind, message: message.slice(0, 500), page: window.location.pathname, detail: detail?.slice(0, 2000) ?? null }),
      }).catch(() => {});
    })();
  } catch {
    // never let reporting cause a problem of its own
  }
}

/** Plain text of a toast's title/description (they can be React elements). */
export function plainText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(plainText).join('');
  if (typeof node === 'object' && 'props' in (node as any)) return plainText((node as any).props?.children);
  return '';
}
