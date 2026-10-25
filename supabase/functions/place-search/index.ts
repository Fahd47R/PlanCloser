import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createPlaceSearchHandler } from "./handler.ts";

Deno.serve(createPlaceSearchHandler({
  getEnv: (name) => Deno.env.get(name),
  createAdmin: (url, serviceRoleKey) => createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  findFeaturedPlaces: async (placeIds) => {
    if (!placeIds.length) return new Map();
    const url = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceRoleKey) return new Map();
    const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const now = new Date().toISOString();
    const { data, error } = await admin.from("featured_locations")
      .select("provider_place_id,sponsor_label")
      .eq("provider", "google")
      .eq("is_active", true)
      .in("provider_place_id", placeIds)
      .lte("starts_at", now)
      .gt("ends_at", now);
    if (error) throw error;
    return new Map((data ?? []).map((row) => [row.provider_place_id, row.sponsor_label]));
  },
}));
