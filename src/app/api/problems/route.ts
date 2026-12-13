// Records a problem a rider hit (crash, script error, red error message) in
// app_problems (migration 028). Anyone may report, signed in or not (a crash can
// happen on the login page), so it's capped: 30 reports per account per hour,
// 300 anonymous reports per hour in total, 3,000 per day for the whole site.
// Limits fail closed (if the count can't be checked, the report is dropped).
// It always answers 204 and never says why a report was dropped.
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getServerAuth } from '@/backend';
import { tidyPage } from '@/lib/problem-text';

const KINDS = new Set(['crash', 'script_error', 'error_message']);
const done = () => new NextResponse(null, { status: 204 });
const clip = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

async function underLimit(supabase: NonNullable<ReturnType<typeof db>>, uid: string | null): Promise<boolean> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  let q = supabase.from('app_problems').select('id', { count: 'exact', head: true }).gte('created_at', hourAgo);
  q = uid ? q.eq('user_id', uid) : q.is('user_id', null);
  const [mine, site] = await Promise.all([q, supabase.from('app_problems').select('id', { count: 'exact', head: true }).gte('created_at', dayAgo)]);
  if (mine.error || site.error || mine.count == null || site.count == null) return false;
  return mine.count < (uid ? 30 : 300) && site.count < 3000;
}

export async function POST(request: Request) {
  try {
    const raw = await request.text();
    if (raw.length > 8000) return done();
    const body = JSON.parse(raw);
    const kind = clip(body?.kind, 20);
    const message = clip(body?.message, 500);
    if (!kind || !KINDS.has(kind) || !message) return done();

    const supabase = db();
    if (!supabase) return done();
    const header = request.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const uid = token ? ((await (await getServerAuth()).verifyIdToken(token, true).catch(() => null))?.uid ?? null) : null;
    if (!(await underLimit(supabase, uid))) return done();

    await supabase.from('app_problems').insert({
      user_id: uid,
      kind,
      message,
      page: tidyPage(clip(body?.page, 300)),
      detail: clip(body?.detail, 2000),
      browser: clip(request.headers.get('user-agent'), 200),
    });
  } catch {
    // A broken report must never cause another error.
  }
  return done();
}
