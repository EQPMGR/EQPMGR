'use client';

// Admin → Problems: what riders run into, even when they don't tell us.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ProblemGroup, ThinImport } from '@/app/api/admin/problems/route';

type Data = { total: number; riders: number; groups: ProblemGroup[]; thinImports: ThinImport[] };
const KIND_LABEL: Record<string, string> = { crash: 'Page crashed', script_error: 'Script error', error_message: 'Error message shown' };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function ProblemsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const res = await fetch('/api/admin/problems', { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Could not load problems.');
        setData(body);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, [user]);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link href="/admin" className="inline-flex items-center text-sm text-muted-foreground hover:underline"><ArrowLeft className="h-4 w-4 mr-1" />Admin</Link>
      <Card>
        <CardHeader>
          <CardTitle>Problems riders hit</CardTitle>
          <CardDescription>
            Crashes, script errors and red error messages from the last 30 days, recorded automatically. Grouped by message, most riders affected first. Kept 90 days.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error && <p className="text-destructive">{error}</p>}
          {!data && !error && <Loader2 className="h-5 w-5 animate-spin" />}
          {data && (
            <>
              <p className="text-sm mb-4">{data.total} report{data.total === 1 ? '' : 's'} from {data.riders} signed-in rider{data.riders === 1 ? '' : 's'}.</p>
              {data.groups.length === 0 && <p className="text-muted-foreground">Nothing yet. 🎉</p>}
              <div className="space-y-2">
                {data.groups.map((g, i) => (
                  <button key={i} type="button" onClick={() => setOpen(open === i ? null : i)} className="w-full text-left rounded-md border p-3 hover:bg-muted/50">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={g.kind === 'error_message' ? 'secondary' : 'destructive'}>{KIND_LABEL[g.kind] ?? g.kind}</Badge>
                      <span className="font-medium break-all">{g.message}</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {g.count}× · {[g.riders ? `${g.riders} rider${g.riders === 1 ? '' : 's'}` : '', g.anonymous ? `${g.anonymous} signed out` : ''].filter(Boolean).join(' + ')} · last {when(g.lastSeen)}
                      {g.pages.length ? ` · on ${g.pages.join(', ')}` : ''}
                    </p>
                    {open === i && (
                      <div className="mt-2 text-xs space-y-1">
                        <p>First seen {when(g.firstSeen)}</p>
                        {g.browser && <p className="text-muted-foreground break-all">{g.browser}</p>}
                        {g.detail && <pre className="whitespace-pre-wrap break-all bg-muted p-2 rounded max-h-64 overflow-auto">{g.detail}</pre>}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      {data && (
        <Card>
          <CardHeader>
            <CardTitle>Imports that found few parts</CardTitle>
            <CardDescription>Bike imports in the last 30 days that found fewer than 5 parts: the rider probably pasted the wrong text, or the page confused the importer.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.thinImports.length === 0 ? <p className="text-muted-foreground">None.</p> : (
              <ul className="text-sm space-y-1">
                {data.thinImports.map((t, i) => (
                  <li key={i}>{when(t.at)} · {t.partsFound ?? 0} parts · {t.method === 'ai' ? 'AI' : 'free parser'} · {t.inputChars.toLocaleString()} characters pasted{t.fallbackReason ? ` · ${t.fallbackReason}` : ''}</li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
