// Admin → Problems: the last 30 days of app_problems (migration 028), grouped
// by message, plus bike imports that found few or no parts (a quiet dead end).
// Rows older than 90 days are deleted here.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAdmin } from '@/lib/server-auth';
import { messageKey } from '@/lib/problem-text';

export type ProblemGroup = {
  kind: string; message: string; count: number; riders: number; anonymous: number;
  firstSeen: string; lastSeen: string; pages: string[]; detail: string | null; browser: string | null;
};
export type ThinImport = { at: string; method: string; partsFound: number | null; inputChars: number; fallbackReason: string | null };

export async function GET(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ error: 'Server is missing Supabase settings.' }, { status: 500 });
  const s = createClient(url, key, { auth: { persistSession: false } });

  await s.from('app_problems').delete().lt('created_at', new Date(Date.now() - 90 * 86400_000).toISOString());
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const [{ data: rows, error }, { data: imports, error: impErr }] = await Promise.all([
    s.from('app_problems').select('created_at,user_id,kind,message,page,detail,browser').gte('created_at', since).order('created_at', { ascending: false }).limit(5000),
    s.from('bike_imports').select('created_at,method,parts_found,input_chars,fallback_reason').gte('created_at', since).lt('parts_found', 5).order('created_at', { ascending: false }).limit(50),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const groups = new Map<string, ProblemGroup & { users: Set<string>; pageCounts: Map<string, number> }>();
  for (const r of rows ?? []) {
    const k = `${r.kind}|${messageKey(r.message)}`;
    let g = groups.get(k);
    if (!g) {
      g = { kind: r.kind, message: r.message, count: 0, riders: 0, anonymous: 0, firstSeen: r.created_at, lastSeen: r.created_at, pages: [], detail: r.detail, browser: r.browser, users: new Set(), pageCounts: new Map() };
      groups.set(k, g);
    }
    g.count++;
    if (r.user_id) g.users.add(r.user_id); else g.anonymous++;
    if (r.created_at < g.firstSeen) g.firstSeen = r.created_at;
    if (r.page) g.pageCounts.set(r.page, (g.pageCounts.get(r.page) ?? 0) + 1);
  }
  const list: ProblemGroup[] = [...groups.values()].map(({ users, pageCounts, ...g }) => ({
    ...g, riders: users.size, pages: [...pageCounts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p]) => p),
  })).sort((a, b) => b.riders - a.riders || b.count - a.count);

  const thin: ThinImport[] = impErr ? [] : (imports ?? []).map((i) => ({ at: i.created_at, method: i.method, partsFound: i.parts_found, inputChars: i.input_chars, fallbackReason: i.fallback_reason }));
  const riders = new Set((rows ?? []).map((r) => r.user_id).filter(Boolean)).size;
  return NextResponse.json({ total: rows?.length ?? 0, riders, groups: list, thinImports: thin });
}
