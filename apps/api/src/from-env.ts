import { createApp, type AppDeps } from './app.ts';
import { cachedJwks } from './auth.ts';
import { supabaseCreateCampaign, supabaseListCampaigns, supabaseListRulesets } from './campaigns.ts';
import type { Env } from './env.ts';
import { supabaseCreateInvite, supabaseJoinCampaign, supabaseListInvites, supabaseRevokeInvite } from './invites.ts';
import {
  supabaseApplyChange,
  supabaseCreateCharacter,
  supabaseDeleteCharacter,
  supabaseGetCampaignRuleset,
  supabaseGetCharacter,
  supabaseListChanges,
  supabaseListCharacters,
} from './characters.ts';
import { supabaseExtractionStore } from './extraction-store.ts';
import { openAiCompatibleClient } from './llm.ts';
import { supabaseReviewStore } from './review.ts';
import { supabaseRulingsStore } from './rulings.ts';
import { supabaseCreateNote, supabaseDeleteNote, supabaseListNotes } from './notes.ts';
import { createOriginMatcher } from './origins.ts';
import { supabaseCreateSession, supabaseDeleteSession, supabaseListSessions } from './sessions.ts';
import { supabaseGetOwnProfile } from './profiles.ts';
import { supabaseSearchRules } from './rules.ts';

/** As dependências reais da API, a partir do ambiente já validado. */
export function depsFromEnv(env: Env): AppDeps {
  const authUrl = `${env.SUPABASE_URL}/auth/v1`;
  const preview =
    env.VERCEL_PREVIEW_PROJECT && env.VERCEL_PREVIEW_SCOPE
      ? { project: env.VERCEL_PREVIEW_PROJECT, scope: env.VERCEL_PREVIEW_SCOPE }
      : undefined;
  return {
    keys: cachedJwks(`${authUrl}/.well-known/jwks.json`),
    issuer: authUrl,
    getOwnProfile: supabaseGetOwnProfile(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    searchRules: supabaseSearchRules(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listRulesets: supabaseListRulesets(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listCampaigns: supabaseListCampaigns(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    createCampaign: supabaseCreateCampaign(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    createInvite: supabaseCreateInvite(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listInvites: supabaseListInvites(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    revokeInvite: supabaseRevokeInvite(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    joinCampaign: supabaseJoinCampaign(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    getCampaignRuleset: supabaseGetCampaignRuleset(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    createCharacter: supabaseCreateCharacter(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listCharacters: supabaseListCharacters(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    deleteCharacter: supabaseDeleteCharacter(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    getCharacter: supabaseGetCharacter(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    applyChange: supabaseApplyChange(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listChanges: supabaseListChanges(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listSessions: supabaseListSessions(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    createSession: supabaseCreateSession(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    deleteSession: supabaseDeleteSession(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    listNotes: supabaseListNotes(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    createNote: supabaseCreateNote(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    deleteNote: supabaseDeleteNote(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    llm:
      env.LLM_API_URL && env.LLM_API_KEY && env.LLM_MODEL
        ? openAiCompatibleClient({ url: env.LLM_API_URL, apiKey: env.LLM_API_KEY, model: env.LLM_MODEL })
        : null,
    extraction: supabaseExtractionStore(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    review: supabaseReviewStore(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    rulings: supabaseRulingsStore(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY),
    isAllowedOrigin: createOriginMatcher(env.WEB_ORIGIN, preview),
    commit: env.RENDER_GIT_COMMIT ?? null,
  };
}

/** Monta a API com as dependências reais. */
export function createAppFromEnv(env: Env) {
  return createApp(depsFromEnv(env));
}
