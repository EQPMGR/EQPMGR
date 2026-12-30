// Server-only: permanently deletes a rider's account. Not a 'use server'
// module: the caller must have verified the login first.
import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureValidStravaToken, type StravaCredentials } from '@/lib/strava';

/** Statuses where the shop is physically holding the bike. */
const BIKE_AT_SHOP = ['Bike in Shop', 'Awaiting Parts', 'Awaiting Service', 'In Service', 'Testing', 'Bike Ready'];

export const SUPPORT_EMAIL = 'app@eqpmgr.com';

/** Why this account can't be deleted right now, in words for the rider, or null. */
export async function accountDeleteBlocker(s: SupabaseClient, uid: string): Promise<string | null> {
  // Riders and shops share one login system. Deleting a shop's login here would
  // strand its customers' work orders and its bills.
  const { data: shops, error: shopError } = await s.from('service_providers').select('id').or(`id.eq.${uid},owner_id.eq.${uid}`).limit(1);
  if (shopError) throw shopError;
  if (shops?.length) {
    return `This login also runs a shop on EQPMGR, so it can't be deleted here. Email ${SUPPORT_EMAIL} and we'll close it with you.`;
  }

  const { data: jobs, error: jobError } = await s.from('work_orders').select('equipment_name, provider_name')
    .eq('user_id', uid).in('status', BIKE_AT_SHOP).limit(1);
  if (jobError) throw jobError;
  if (jobs?.length) {
    const { equipment_name: bike, provider_name: shop } = jobs[0];
    return `${shop || 'A shop'} still has ${bike || 'your bike'} for service. You can delete your account once that job is marked completed. Stuck? Email ${SUPPORT_EMAIL}.`;
  }
  return null;
}

/** Tell Strava we no longer have access. Best effort: never blocks the deletion. */
async function disconnectStrava(s: SupabaseClient, uid: string, strava: StravaCredentials) {
  try {
    const { accessToken } = await ensureValidStravaToken(s, uid, strava);
    await fetch('https://www.strava.com/oauth/deauthorize', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.warn('Strava disconnect during account deletion failed', (e as Error)?.message);
  }
}

/**
 * Deletes everything. The app_users row goes in one statement and the database
 * removes the rider's bikes, parts, rides, history, work orders and logs with
 * it (on delete cascade), all or nothing. Shared catalog entries stay, without
 * the rider's id. The login goes last, so a failure can simply be retried.
 */
export async function deleteAccount(s: SupabaseClient, uid: string): Promise<void> {
  const { data: profile, error: profileError } = await s.from('app_users').select('strava').eq('id', uid).maybeSingle();
  if (profileError) throw profileError;
  const strava = profile?.strava as StravaCredentials | null | undefined;

  if (strava?.accessToken) await disconnectStrava(s, uid, strava);

  const { error: photoError } = await s.storage.from('uploads').remove([`avatars/${uid}`]);
  if (photoError) throw photoError;

  if (strava?.athleteId) {
    const { error } = await s.from('strava_webhook_events').delete().eq('owner_id', strava.athleteId);
    if (error) throw error;
  }

  const { error: dataError } = await s.from('app_users').delete().eq('id', uid);
  if (dataError) throw dataError;

  const { error: loginError } = await s.auth.admin.deleteUser(uid);
  if (loginError) throw loginError;
}
