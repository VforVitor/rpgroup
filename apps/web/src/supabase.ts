import { createClient } from '@supabase/supabase-js';
import type { WebEnv } from './env.ts';

export function createSupabase(env: WebEnv) {
  return createClient(env.supabaseUrl, env.supabasePublishableKey);
}
