'use client';

// Buyer side of a bike transfer: enter the seller's code, check the bike, accept.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bike, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { previewBikeTransferAction, acceptBikeTransferAction, type TransferPreview } from './actions';

export default function TransferPage() {
  const router = useRouter();
  const { user } = useAuth();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [bike, setBike] = useState<TransferPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('code');
    if (c) setCode(c);
  }, []);

  // A wrong or expired code is the rider's to fix, not an app problem: shown on the page, not as a red message.
  const check = async () => {
    if (!user || !code.trim()) return;
    setBusy(true); setProblem(null); setBike(null);
    const r = await previewBikeTransferAction({ idToken: await user.getIdToken(), code });
    setBusy(false);
    if (r.success) setBike(r.bike); else setProblem(r.message);
  };

  const accept = async () => {
    if (!user) return;
    setBusy(true); setProblem(null);
    const r = await acceptBikeTransferAction({ idToken: await user.getIdToken(), code });
    setBusy(false);
    if (r.success) {
      toast({ title: 'The bike is yours', description: `${bike?.name ?? 'Your new bike'} is now in your garage.` });
      router.push(`/equipment/${r.equipmentId}`);
    } else {
      setProblem(r.message);
    }
  };

  return (
    <div className="max-w-xl mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Got a bike from another EQPMGR rider?</CardTitle>
          <CardDescription>
            Enter the transfer code the seller gave you. The bike moves into your garage with every part, its wear and its service record.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="code">Transfer code</Label>
            <div className="flex gap-2">
              <Input id="code" placeholder="e.g. K7QF-9XMB" value={code} autoComplete="off" className="font-mono tracking-widest uppercase"
                onChange={(e) => { setCode(e.target.value); setBike(null); setProblem(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') check(); }} />
              <Button onClick={check} disabled={busy || !code.trim()}>
                {busy && !bike ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Check'}
              </Button>
            </div>
            {problem && <p className="text-sm text-destructive">{problem}</p>}
          </div>

          {bike && (
            <div className="rounded-md border p-4 space-y-3">
              <div className="flex items-start gap-3">
                <Bike className="h-6 w-6 mt-1" />
                <div>
                  <p className="font-semibold">{bike.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {[bike.brand, bike.model, bike.modelYear].filter(Boolean).join(' ')}
                    {bike.frameSize ? ` · size ${bike.frameSize}` : ''}{bike.type ? ` · ${bike.type}` : ''}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {bike.parts} part{bike.parts === 1 ? '' : 's'} on record · {bike.totalDistanceKm.toLocaleString()} km ridden
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                You&apos;ll get its parts and wear, maintenance log and part history. The seller keeps their rides, shop requests and bike fit. You can rename the bike and add your own purchase details afterwards.
              </p>
              <Button onClick={accept} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Add this bike to my garage
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
