"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// The publishable (anon) key is meant to be public: it only works within the
// Row Level Security rules in supabase/schema.sql. Env vars override these.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://bcyxtqfuogpnhadkisyq.supabase.co";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_p8IxYjUxgVjJ7rfbeUcUXA__a2Fsvf1";

export const isConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

/** Browser Supabase client, created on first use. */
export function supabase(): SupabaseClient {
  if (!isConfigured) {
    throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
  }
  if (!client) {
    client = createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}
