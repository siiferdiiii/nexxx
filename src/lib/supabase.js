import { createClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawKey = (
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

export const isSupabaseConfigured =
  Boolean(rawUrl && rawKey) &&
  rawUrl.startsWith('http') &&
  !rawUrl.includes('your-project.supabase.co') &&
  rawKey !== 'your-supabase-anon-key';

export const supabase = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export const ADMIN_WA = (import.meta.env.VITE_ADMIN_WA || '6285337103031').replace(/[^\d]/g, '');
export const ADMIN_WA_DISPLAY = '+62 853-3710-3031';
export const buildWaUrl = (message) =>
  `https://wa.me/${ADMIN_WA}?text=${encodeURIComponent(message)}`;
