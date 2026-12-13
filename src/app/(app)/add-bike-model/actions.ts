'use server';

import { createClient } from '@supabase/supabase-js';
import { verifyAdminToken, verifyUserToken } from '@/lib/server-auth';
import type { AddBikeModelFormValues } from './page';
import { saveBikeModel } from '@/lib/bike-model-save';
import { DuplicateBikeError, type CatalogBikeHit } from '@/lib/catalog-bike-lookup';

function getSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error('Missing Supabase configuration');
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false }
  });
}

export async function saveBikeModelAction({
    idToken,
    values,
    catalogOnly = false,
}: {
    idToken: string;
    values: AddBikeModelFormValues;
    /** Admins only: add to the shared catalog without adding the bike to their garage. */
    catalogOnly?: boolean;
}): Promise<{ success: boolean; message: string; equipmentId?: string | null; existingBike?: CatalogBikeHit }> {

    try {
        const { uid } = catalogOnly ? await verifyAdminToken(idToken) : await verifyUserToken(idToken);
        const supabase = getSupabaseClient();
        const { equipmentId } = await saveBikeModel(supabase, { uid, values, addToGarage: !catalogOnly });

        return {
            success: true,
            message: catalogOnly
                ? `${values.brand} ${values.model} (${values.modelYear}) has been added to the catalog.`
                : `${values.brand} ${values.model} (${values.modelYear}) is in your garage.`,
            equipmentId,
        };
    } catch (error: any) {
        console.error("Failed to save bike model via server action:", error);
        if (error instanceof DuplicateBikeError) {
            return { success: false, message: error.message, existingBike: error.existing };
        }
        return {
            success: false,
            message: error.message || 'An unexpected error occurred while saving the bike model.'
        };
    }
}
