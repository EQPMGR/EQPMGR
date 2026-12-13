'use client';

// One message for "you're not signed in", with a button to sign in again.
// It's not an app problem, so it isn't red and isn't logged.
import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';

export function showSignInToast(description = 'Your sign-in has ended. Please sign in again to continue.') {
  toast({
    title: 'Please sign in',
    description,
    action: <ToastAction altText="Sign in" onClick={() => window.location.assign('/login')}>Sign in</ToastAction>,
  });
}
