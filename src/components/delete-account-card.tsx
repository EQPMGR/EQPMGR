'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { deleteMyAccountAction } from '@/app/(app)/settings/profile/actions';
import { getAuth } from '@/backend';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { friendlyError } from '@/lib/friendly-error';

export function DeleteAccountCard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);

  if (!user) return null;

  const handleOpenChange = (next: boolean) => {
    if (busy) return;
    setOpen(next);
    setConfirm('');
    setBlocked(null);
  };

  const handleDelete = async () => {
    setBusy(true);
    setBlocked(null);
    try {
      const result = await deleteMyAccountAction({ idToken: await user.getIdToken(), confirm });
      if (!result.success) {
        if (result.blocked) setBlocked(result.message);
        else toast({ variant: 'destructive', title: 'Account not deleted', description: result.message });
        setBusy(false);
        return;
      }
      // The login no longer exists; this only clears it from this device.
      await getAuth().then((auth) => auth.signOut()).catch(() => {});
      window.location.replace('/login?deleted=1');
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Account not deleted',
        description: friendlyError(err, "We couldn't finish deleting your account. Please try again."),
        errorDetail: err,
      });
      setBusy(false);
    }
  };

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Delete account</CardTitle>
        <CardDescription>Permanently delete your account and everything in it.</CardDescription>
      </CardHeader>
      <CardContent>
        <AlertDialog open={open} onOpenChange={handleOpenChange}>
          <AlertDialogTrigger asChild>
            <Button variant="destructive">Delete my account</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription>
                This can&apos;t be undone. It deletes your profile, bikes, parts, rides, service history and
                shop requests, and disconnects Strava. Selling a bike? Transfer it to the new owner first so
                its history goes with it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {blocked && (
              <Alert>
                <AlertDescription>{blocked}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="confirm-delete">Type DELETE to confirm</Label>
              <Input
                id="confirm-delete"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                disabled={busy}
              />
            </div>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>Keep my account</AlertDialogCancel>
              <Button variant="destructive" onClick={handleDelete} disabled={busy || confirm.trim().toUpperCase() !== 'DELETE'}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {busy ? 'Deleting...' : 'Delete forever'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
