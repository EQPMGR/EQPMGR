'use client';

// Seller side of a bike transfer: make a one-time code for the new owner.
import { useEffect, useState } from 'react';
import { ArrowRightLeft, Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { friendlyError } from '@/lib/friendly-error';
import { getBikeTransferAction, createBikeTransferAction, cancelBikeTransferAction, type TransferStatus } from '@/app/(app)/transfer/actions';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export function TransferBikeDialog({ equipmentId, bikeName }: { equipmentId: string; bikeName: string }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<TransferStatus | null>(null);
  const [fresh, setFresh] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    setFresh(null);
    setStatus(null);
    (async () => {
      const r = await getBikeTransferAction({ idToken: await user.getIdToken(), equipmentId });
      if (r.success) setStatus(r.status);
      else toast({ variant: 'destructive', title: "Couldn't check this bike", description: friendlyError(r.message, 'Please try again.'), errorDetail: r.message });
    })();
  }, [open, user, equipmentId, toast]);

  const make = async () => {
    if (!user) return;
    setBusy(true);
    const r = await createBikeTransferAction({ idToken: await user.getIdToken(), equipmentId });
    setBusy(false);
    if (r.success) {
      setFresh({ code: r.code, expiresAt: r.expiresAt });
      setStatus((s) => ({ openWorkOrders: s?.openWorkOrders ?? 0, openCode: { expiresAt: r.expiresAt } }));
    } else {
      toast({ variant: 'destructive', title: "Couldn't make a code", description: friendlyError(r.message, 'Please try again.'), errorDetail: r.message });
    }
  };

  const cancel = async () => {
    if (!user) return;
    setBusy(true);
    const r = await cancelBikeTransferAction({ idToken: await user.getIdToken(), equipmentId });
    setBusy(false);
    if (r.success) {
      setFresh(null);
      setStatus((s) => (s ? { ...s, openCode: null } : s));
      toast({ title: 'Code cancelled', description: r.message });
    } else {
      toast({ variant: 'destructive', title: "Couldn't cancel the code", description: friendlyError(r.message, 'Please try again.'), errorDetail: r.message });
    }
  };

  const link = fresh ? `${window.location.origin}/transfer?code=${encodeURIComponent(fresh.code)}` : '';
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast({ title: 'Copied' }); } catch { /* the text is on screen to copy by hand */ }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" title="Transfer to a new owner">
          <ArrowRightLeft className="h-4 w-4" />
          <span className="sr-only">Transfer to a new owner</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transfer {bikeName} to a new owner</DialogTitle>
          <DialogDescription>Selling or giving this bike away? Its record can go with it.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <div>
            <p className="font-medium">Goes to the new owner</p>
            <p className="text-muted-foreground">Every part and its wear, the maintenance log, part replacements, chain readings, and the bike&apos;s total distance.</p>
          </div>
          <div>
            <p className="font-medium">Stays with you</p>
            <p className="text-muted-foreground">Your rides, your shop requests and your bike fit. Shops you used will no longer see the bike.</p>
          </div>

          {!status && <Loader2 className="h-4 w-4 animate-spin" />}

          {status && status.openWorkOrders > 0 && (
            <p className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3">
              This bike has a shop job still open. Once the shop finishes it, or you cancel the request, you can transfer the bike.
            </p>
          )}

          {fresh && (
            <div className="rounded-md border p-3 space-y-2">
              <p>Give the new owner this code. They enter it in their EQPMGR account (My Equipment → Add Bike → Enter a transfer code), or open the link.</p>
              <div className="flex items-center gap-2">
                <span className="font-mono text-2xl tracking-widest">{fresh.code}</span>
                <Button size="icon" variant="ghost" onClick={() => copy(fresh.code)} title="Copy code"><Copy className="h-4 w-4" /></Button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs break-all text-muted-foreground">{link}</span>
                <Button size="icon" variant="ghost" onClick={() => copy(link)} title="Copy link"><Copy className="h-4 w-4" /></Button>
              </div>
              <p className="text-muted-foreground">Works once, until {day(fresh.expiresAt)}. Write it down now: we can&apos;t show it again.</p>
            </div>
          )}

          {!fresh && status?.openCode && (
            <p className="rounded-md border p-3">
              A transfer code for this bike works until {day(status.openCode.expiresAt)}. Lost it? Make a new one; the old code stops working.
            </p>
          )}
        </div>

        <DialogFooter className="gap-2">
          {status?.openCode && <Button variant="outline" onClick={cancel} disabled={busy}>Cancel code</Button>}
          {status && !fresh && status.openWorkOrders === 0 && (
            <Button onClick={make} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {status.openCode ? 'Make a new code' : 'Make a transfer code'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
