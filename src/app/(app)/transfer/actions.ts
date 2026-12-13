'use server';

// Bike transfer to a new owner (migration 029). The seller makes a one-time
// code; the buyer enters it and accepts. Every action checks the login itself.
import { createClient } from '@supabase/supabase-js';
import { verifyUserToken } from '@/lib/server-auth';
import {
  newTransferCode, hashTransferCode, cleanTransferCode, transferErrorText,
  TRANSFER_DAYS, MAX_FAILED_TRIES_PER_HOUR,
} from '@/lib/bike-transfer';

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing Supabase configuration');
  return createClient(url, key, { auth: { persistSession: false } });
}

const OPEN_FILTER = '("Completed","Cancelled","cancelled")';

async function ownedBike(s: ReturnType<typeof db>, equipmentId: string, uid: string) {
  const { data, error } = await s.from('equipment').select('id, name').eq('id', equipmentId).eq('user_id', uid).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Bike not found.');
  return data;
}

async function openWorkOrders(s: ReturnType<typeof db>, equipmentId: string) {
  const { count, error } = await s.from('work_orders').select('id', { count: 'exact', head: true })
    .eq('equipment_id', equipmentId).not('status', 'in', OPEN_FILTER);
  if (error) throw error;
  return count ?? 0;
}

export type TransferStatus = { openCode: { expiresAt: string } | null; openWorkOrders: number };

/** Seller: is there a code waiting, and does anything block a transfer? */
export async function getBikeTransferAction({ idToken, equipmentId }: { idToken: string; equipmentId: string }): Promise<{ success: true; status: TransferStatus } | { success: false; message: string }> {
  try {
    const { uid } = await verifyUserToken(idToken);
    const s = db();
    await ownedBike(s, equipmentId, uid);
    const { data } = await s.from('bike_transfers').select('expires_at')
      .eq('equipment_id', equipmentId).is('cancelled_at', null).is('accepted_at', null)
      .gt('expires_at', new Date().toISOString()).maybeSingle();
    return { success: true, status: { openCode: data ? { expiresAt: data.expires_at } : null, openWorkOrders: await openWorkOrders(s, equipmentId) } };
  } catch (e: any) {
    return { success: false, message: e.message || "Couldn't check this bike." };
  }
}

/** Seller: make a new code (any earlier code for this bike stops working). The code is shown once. */
export async function createBikeTransferAction({ idToken, equipmentId }: { idToken: string; equipmentId: string }): Promise<{ success: true; code: string; expiresAt: string } | { success: false; message: string }> {
  try {
    const { uid } = await verifyUserToken(idToken);
    const s = db();
    await ownedBike(s, equipmentId, uid);
    if (await openWorkOrders(s, equipmentId)) {
      return { success: false, message: 'This bike has a shop job still open. Close or cancel it before transferring the bike.' };
    }
    const now = new Date().toISOString();
    const { error: cancelError } = await s.from('bike_transfers').update({ cancelled_at: now })
      .eq('equipment_id', equipmentId).is('cancelled_at', null).is('accepted_at', null);
    if (cancelError) throw cancelError;

    const code = newTransferCode();
    const expiresAt = new Date(Date.now() + TRANSFER_DAYS * 86400_000).toISOString();
    const { error } = await s.from('bike_transfers').insert({ equipment_id: equipmentId, from_user_id: uid, code_hash: hashTransferCode(code), expires_at: expiresAt });
    if (error) throw error;
    return { success: true, code, expiresAt };
  } catch (e: any) {
    return { success: false, message: e.message || "Couldn't make a transfer code." };
  }
}

/** Seller: stop the code working. */
export async function cancelBikeTransferAction({ idToken, equipmentId }: { idToken: string; equipmentId: string }): Promise<{ success: boolean; message: string }> {
  try {
    const { uid } = await verifyUserToken(idToken);
    const s = db();
    await ownedBike(s, equipmentId, uid);
    const { error } = await s.from('bike_transfers').update({ cancelled_at: new Date().toISOString() })
      .eq('equipment_id', equipmentId).is('cancelled_at', null).is('accepted_at', null);
    if (error) throw error;
    return { success: true, message: 'The code no longer works.' };
  } catch (e: any) {
    return { success: false, message: e.message || "Couldn't cancel the code." };
  }
}

export type TransferPreview = {
  name: string; brand: string | null; model: string | null; modelYear: number | null; type: string | null;
  frameSize: string | null; parts: number; totalDistanceKm: number; expiresAt: string;
};

/** Buyer: find the code's transfer. Counts failed tries, so codes can't be guessed. */
async function findTransfer(s: ReturnType<typeof db>, uid: string, code: string) {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: countError } = await s.from('bike_transfer_attempts').select('id', { count: 'exact', head: true })
    .eq('user_id', uid).eq('ok', false).gte('created_at', since);
  if (countError || count == null) throw new Error("Couldn't check the code right now. Please try again in a minute.");
  if (count >= MAX_FAILED_TRIES_PER_HOUR) throw new Error('Too many wrong codes. Please wait an hour and try again.');

  const clean = cleanTransferCode(code);
  const { data: t } = clean.length === 8
    ? await s.from('bike_transfers').select('*').eq('code_hash', hashTransferCode(clean)).maybeSingle()
    : { data: null };
  await s.from('bike_transfer_attempts').insert({ user_id: uid, ok: !!t });
  if (!t) throw new Error("We couldn't find that code. Check it and try again.");
  if (t.accepted_at) throw new Error(transferErrorText('TRANSFER_USED'));
  if (t.cancelled_at) throw new Error(transferErrorText('TRANSFER_CANCELLED'));
  if (new Date(t.expires_at) < new Date()) throw new Error(transferErrorText('TRANSFER_EXPIRED'));
  if (t.from_user_id === uid) throw new Error('This is your own bike. Give the code to the new owner to enter in their account.');
  return t;
}

/** Buyer: what bike the code is for (no details about the seller). */
export async function previewBikeTransferAction({ idToken, code }: { idToken: string; code: string }): Promise<{ success: true; bike: TransferPreview } | { success: false; message: string }> {
  try {
    const { uid } = await verifyUserToken(idToken);
    const s = db();
    const t = await findTransfer(s, uid, code);
    const [{ data: bike, error }, { count: parts }] = await Promise.all([
      s.from('equipment').select('name, brand, model, model_year, type, frame_size, total_distance').eq('id', t.equipment_id).maybeSingle(),
      s.from('components').select('id', { count: 'exact', head: true }).eq('equipment_id', t.equipment_id),
    ]);
    if (error || !bike) throw new Error('The seller no longer has this bike.');
    return {
      success: true,
      bike: {
        name: bike.name, brand: bike.brand, model: bike.model, modelYear: bike.model_year ?? null, type: bike.type ?? null,
        frameSize: bike.frame_size ?? null, parts: parts ?? 0, totalDistanceKm: Math.round(Number(bike.total_distance) || 0), expiresAt: t.expires_at,
      },
    };
  } catch (e: any) {
    return { success: false, message: e.message || "Couldn't check that code." };
  }
}

/** Buyer: accept. The bike, its parts and history move to the buyer's garage. */
export async function acceptBikeTransferAction({ idToken, code }: { idToken: string; code: string }): Promise<{ success: true; equipmentId: string } | { success: false; message: string }> {
  try {
    const { uid } = await verifyUserToken(idToken);
    const s = db();
    const t = await findTransfer(s, uid, code);
    const { data, error } = await s.rpc('transfer_bike', { p_transfer_id: t.id, p_to_user_id: uid });
    if (error) return { success: false, message: transferErrorText(error.message) };
    return { success: true, equipmentId: data as string };
  } catch (e: any) {
    return { success: false, message: e.message || "Couldn't transfer the bike." };
  }
}
