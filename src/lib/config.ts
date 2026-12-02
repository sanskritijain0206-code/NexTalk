// The publishable (anon) key is meant to be public: it only works within the
// Row Level Security rules in supabase/schema.sql. Env vars override these.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://bcyxtqfuogpnhadkisyq.supabase.co";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_p8IxYjUxgVjJ7rfbeUcUXA__a2Fsvf1";
