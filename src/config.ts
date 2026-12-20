// Both values are public by design: the publishable key only lets a phone sign in
// anonymously and call the checked functions in supabase/migrations/0003_api.sql.
// Never put a "secret" or "service_role" key in this repo.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://gqzsljnllcslewwgpvzu.supabase.co';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_fIP4pRZMk1-Hxwymasbudw_gcz2o32k';

// Where the web version is hosted. Used in invite messages and as the map's referrer.
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || 'https://samarthgit0012.github.io/Dhappa/';

export const SYNC_MS = { lobby: 3000, running: 4000, ended: 8000, scope: 2000 } as const;
export const ZONE_GRACE_S = 60;
// The policy page is only published once it names a contact (see README), so the app only links to it then.
export const POLICY_PUBLISHED = false;
