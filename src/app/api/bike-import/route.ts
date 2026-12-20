import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireUser } from '@/lib/server-auth';
import { isAllowedAdminEmail } from '@/lib/admin-access';
import { extractBikeSpecs, toFormComponent, SPEC_MODEL } from '@/lib/spec-extract';
import { matchCatalogParts } from '@/lib/catalog-match';
import { parseSpecLink, readSpecPage, SpecPageError } from '@/lib/spec-page';

// POST /api/bike-import: pasted spec-page text, or a link to the page -> structured build for the
// Add Bike Model form, with catalog matches and an "already in catalog" check.
// Body: { text or url, brand?, model?, year? }. A link is read by src/lib/spec-page.ts;
// when that fails the answer has code 'bad_link' or 'link_unreadable' and no AI is used.
//
// This is the ONLY code path that can spend money on the Anthropic API. Cost
// guardrails, in order (see CLAUDE.md -> Build bike from text):
//   1. verified login (bots get 401 before anything runs)
//   2. per-rider limit: RIDER_DAILY_LIMIT imports per 24 h (admins exempt)
//   3. site-wide limit: SITE_DAILY_AI_LIMIT AI imports per 24 h; past it, the free parser
//   4. per-call caps: MAX_CHARS input here, max output tokens in spec-extract.ts
//   5. kill switch: BIKE_IMPORT_AI_DISABLED=1 in Netlify -> parser only
//   6. outside the code: the Anthropic Console spend limit (no auto-reload)
// The import is logged (reserved) BEFORE the AI call, so parallel requests
// can't slip past the limits.

const RIDER_DAILY_LIMIT = 10;
const SITE_DAILY_AI_LIMIT = Number(process.env.BIKE_IMPORT_SITE_DAILY_LIMIT) || 100;
const MAX_CHARS = 30_000;
const RIDER_DAILY_FAILED_LINKS = 20;
/** Start of fallback_reason for links that couldn't be read (shown on Admin -> Problems). */
const LINK_FAILED = 'link not read';
const BAD_LINK_TEXT = "That doesn't look like a web page link. Copy the whole address from your browser's address bar.";

function serviceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

export async function POST(request: Request) {
  const auth = await requireUser(request);
  if (!auth.ok) return auth.response;
  const { uid, email } = auth.user;

  const body = await request.json().catch(() => ({}));
  let text = typeof body.text === 'string' ? body.text.trim() : '';
  const link = typeof body.url === 'string' ? body.url.trim() : '';
  if (!text && !link) return NextResponse.json({ error: 'Paste a link or the spec page text first.' }, { status: 400 });
  if (text.length > MAX_CHARS) return NextResponse.json({ error: 'That is a lot of text. Paste just the product page.' }, { status: 400 });

  let pageUrl: URL | null = null;
  if (!text) {
    try {
      pageUrl = parseSpecLink(link);
    } catch {
      return NextResponse.json({ error: BAD_LINK_TEXT, code: 'bad_link' }, { status: 400 });
    }
  }

  const supabase = serviceClient();
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();

  if (!isAllowedAdminEmail(email)) {
    const mine = () => supabase.from('bike_imports').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('created_at', since);
    // A link we couldn't read doesn't use up an import, but has its own limit.
    const [imports, failedLinks] = await Promise.all([
      mine().or(`fallback_reason.is.null,fallback_reason.not.like.${LINK_FAILED}*`),
      mine().like('fallback_reason', `${LINK_FAILED}%`),
    ]);
    if (imports.error || failedLinks.error) return NextResponse.json({ error: 'Import is unavailable right now.' }, { status: 503 }); // fail closed
    if ((imports.count ?? 0) >= RIDER_DAILY_LIMIT) {
      return NextResponse.json({ error: `You've reached today's limit of ${RIDER_DAILY_LIMIT} imports. Try again tomorrow.` }, { status: 429 });
    }
    if (pageUrl && (failedLinks.count ?? 0) >= RIDER_DAILY_FAILED_LINKS) {
      return NextResponse.json({ error: 'Several links couldn\'t be read today. Copy the spec list from the page and paste it below instead.', code: 'link_unreadable' }, { status: 422 });
    }
  }

  const { count: siteAiCount, error: siteError } = await supabase.from('bike_imports')
    .select('id', { count: 'exact', head: true }).eq('method', 'ai').gte('created_at', since);
  const aiAllowed = !siteError && (siteAiCount ?? 0) < SITE_DAILY_AI_LIMIT && process.env.BIKE_IMPORT_AI_DISABLED !== '1';
  const aiBlockedReason = siteError ? 'AI import is unavailable right now'
    : process.env.BIKE_IMPORT_AI_DISABLED === '1' ? 'AI import is turned off'
    : !aiAllowed ? 'AI import has reached today\'s site-wide limit' : undefined;

  // Reserve the log row first so concurrent requests count against the limits.
  const { data: reserved, error: reserveError } = await supabase.from('bike_imports')
    .insert({ user_id: uid, method: aiAllowed ? 'ai' : 'parser', model: aiAllowed ? SPEC_MODEL : null, input_chars: text.length })
    .select('id').single();
  if (reserveError) return NextResponse.json({ error: 'Import is unavailable right now.' }, { status: 503 }); // fail closed

  if (pageUrl) {
    try {
      text = await readSpecPage(pageUrl, MAX_CHARS);
    } catch (error) {
      const failure = error instanceof SpecPageError ? error : new SpecPageError('unreadable', 'reader failed');
      if (!(error instanceof SpecPageError)) console.error('[bike-import] reading the link failed', error);
      await supabase.from('bike_imports').update({
        method: 'parser', model: null, parts_found: 0,
        fallback_reason: `${LINK_FAILED}: ${pageUrl.hostname.slice(0, 100)} (${failure.reason})`,
      }).eq('id', reserved.id);
      return failure.code === 'bad_link'
        ? NextResponse.json({ error: BAD_LINK_TEXT, code: 'bad_link' }, { status: 400 })
        : NextResponse.json({ error: "We couldn't read the parts list from that page. Some websites don't allow it. Copy the spec list from the page and paste it below instead.", code: 'link_unreadable' }, { status: 422 });
    }
    await supabase.from('bike_imports').update({ input_chars: text.length }).eq('id', reserved.id);
  }

  const year = Number(body.year);
  const started = Date.now();
  const extraction = await extractBikeSpecs(text, {
    brand: typeof body.brand === 'string' && body.brand.trim() ? body.brand.trim() : undefined,
    model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined,
    modelYear: Number.isInteger(year) && year > 1900 && year < 2100 ? year : undefined,
  }, { allowAi: aiAllowed, blockedReason: aiBlockedReason });
  const durationMs = Date.now() - started;
  const bike = extraction.bike;

  // Catalog matches for each part. (Whether the bike itself is already in the
  // catalog is checked on the page, as the rider types: CatalogBikeMatches.)
  const parts = bike.components.map((c) => ({ ...toFormComponent(c), confidence: c.confidence, sourceText: c.sourceText }));
  let matches: Awaited<ReturnType<typeof matchCatalogParts>> = parts.map(() => null);
  try {
    matches = await matchCatalogParts(supabase, parts.map((p) => ({ slot: p.name, brand: p.brand, series: p.series, model: p.model, size: p.size, system: p.system })));
  } catch (error) {
    console.error('[bike-import] catalog matching failed', error);
  }


  await supabase.from('bike_imports').update({
    method: extraction.method,
    model: extraction.method === 'ai' ? SPEC_MODEL : null,
    input_tokens: extraction.usage?.inputTokens ?? null,
    output_tokens: extraction.usage?.outputTokens ?? null,
    duration_ms: durationMs,
    parts_found: parts.length,
    parts_matched: matches.filter(Boolean).length,
    fallback_reason: extraction.fallbackReason ?? null,
  }).eq('id', reserved.id);

  // Shape the Add Bike Model form already understands (name/brand/series/model/size/system/chainringN),
  // plus review details it ignores.
  const result = {
    brand: bike.brand ?? undefined,
    model: bike.model ?? undefined,
    modelYear: bike.modelYear ?? undefined,
    type: bike.bikeType ?? undefined,
    isEbike: bike.isEbike,
    wheelSize: bike.wheelSize ?? undefined,
    warnings: bike.warnings,
    components: parts.map((p, i) => ({
      ...p,
      catalogMatch: matches[i] ? { id: matches[i]!.part.id, kind: matches[i]!.kind, label: [matches[i]!.part.brand, matches[i]!.part.series, matches[i]!.part.model].filter(Boolean).join(' ') } : null,
    })),
  };

  return NextResponse.json({ result, method: extraction.method, fallbackReason: extraction.fallbackReason ?? null });
}
