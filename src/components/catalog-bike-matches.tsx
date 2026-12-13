'use client';

// "This bike is already in the catalog": shown on the Add Bike Model form and the
// import page as the rider types the brand, model and year, so they add the
// existing bike (with all its parts) instead of building a duplicate.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import { findCatalogBikes, type CatalogBikeHit } from '@/lib/catalog-bike-lookup';

export function addCatalogBikeHref(hit: Pick<CatalogBikeHit, 'id' | 'brand'>) {
  return `/equipment?addBike=${encodeURIComponent(hit.id)}&brand=${encodeURIComponent(hit.brand)}`;
}

const name = (h: CatalogBikeHit) => `${h.brand} ${h.model}${h.modelYear ? ` (${h.modelYear})` : ''}`;
const partsText = (n: number) => (n ? `${n} part${n === 1 ? '' : 's'}` : 'no parts yet');

export function CatalogBikeMatches({
  brand, model, modelYear, catalogMode = false,
}: {
  brand?: string | null; model?: string | null; modelYear?: number | string | null;
  /** Admin building the catalog: no "add to garage" buttons. */
  catalogMode?: boolean;
}) {
  const [hits, setHits] = useState<CatalogBikeHit[]>([]);
  const year = modelYear ? Number(modelYear) : null;

  useEffect(() => {
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const found = await findCatalogBikes(supabase, { brand, model, modelYear: year });
        if (!stale) setHits(found);
      } catch {
        if (!stale) setHits([]); // a failed check just shows nothing; the save still refuses duplicates
      }
    }, 500);
    return () => { stale = true; clearTimeout(t); };
  }, [brand, model, year]);

  if (!hits.length) return null;
  const exact = hits.find((h) => h.exact);
  const others = hits.filter((h) => h !== exact);

  return (
    <div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm space-y-3">
      {exact && (
        <div className="space-y-2">
          <p>
            <Info className="mr-1 inline h-4 w-4" />
            <strong>{name(exact)}</strong> is already in the bike catalog, with {partsText(exact.parts)}.{' '}
            {catalogMode ? 'There’s no need to add it again.' : 'Add it to your garage instead of building it again.'}
          </p>
          {!catalogMode && (
            <Button asChild size="sm"><Link href={addCatalogBikeHref(exact)}>Add it to my garage</Link></Button>
          )}
        </div>
      )}
      {others.length > 0 && (
        <div className="space-y-2">
          <p>{exact ? 'Similar bikes in the catalog:' : <><Info className="mr-1 inline h-4 w-4" />Is your bike one of these? They’re already in the catalog:</>}</p>
          <ul className="space-y-1">
            {others.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-2">
                <span><strong>{name(h)}</strong> · {partsText(h.parts)}</span>
                {!catalogMode && (
                  <Button asChild size="sm" variant="outline" className="h-7"><Link href={addCatalogBikeHref(h)}>Add this one</Link></Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
