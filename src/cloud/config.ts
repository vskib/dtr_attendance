/** Both values are public by design. Without them the app runs in test mode, with no sign-in and no sync. */
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '') as string
export const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_KEY ?? '') as string
export const CLOUD = SUPABASE_URL !== '' && SUPABASE_KEY !== ''
