'use server';

import { createClient } from '@supabase/supabase-js';
import { verifyUserToken } from '@/lib/server-auth';
import { isAllowedAdminEmail } from '@/lib/admin-access';
import { accountDeleteBlocker, deleteAccount, SUPPORT_EMAIL } from '@/lib/delete-account';

/** Permanently deletes the signed-in rider's own account (the token decides whose). */
export async function deleteMyAccountAction({ idToken, confirm }: { idToken: string; confirm: string }): Promise<{ success: true } | { success: false; blocked: boolean; message: string }> {
  try {
    const { uid, email } = await verifyUserToken(idToken);
    if (confirm.trim().toUpperCase() !== 'DELETE') {
      return { success: false, blocked: true, message: 'Type DELETE to confirm.' };
    }
    if (isAllowedAdminEmail(email)) {
      return { success: false, blocked: true, message: "This is the EQPMGR admin login, so it can't be deleted here." };
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Missing Supabase configuration');
    const s = createClient(url, key, { auth: { persistSession: false } });

    const blocker = await accountDeleteBlocker(s, uid);
    if (blocker) return { success: false, blocked: true, message: blocker };

    await deleteAccount(s, uid);
    return { success: true };
  } catch (e) {
    console.error('Account deletion failed', e);
    return { success: false, blocked: false, message: `We couldn't finish deleting your account. Please try again, or email ${SUPPORT_EMAIL}.` };
  }
}
