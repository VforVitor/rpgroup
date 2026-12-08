import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';

describe('parseEnv', () => {
  it('aceita a configuração válida, usa a porta padrão e tira a barra final da origem', () => {
    expect(
      parseEnv({ SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_PUBLISHABLE_KEY: 'pk', WEB_ORIGIN: 'http://localhost:5173/' }),
    ).toEqual({
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: 'pk',
      WEB_ORIGIN: 'http://localhost:5173',
      PORT: 3000,
      DEPLOY_ENV: 'local',
    });
  });

  it('lista as variáveis com problema sem mostrar os valores', () => {
    expect(() => parseEnv({ SUPABASE_URL: 'nao-e-url', SUPABASE_PUBLISHABLE_KEY: 'segredo-que-nao-deve-aparecer' }))
      .toThrow(/SUPABASE_URL/);
    try {
      parseEnv({ SUPABASE_URL: 'nao-e-url', PORT: 'abc' });
    } catch (e) {
      expect((e as Error).message).not.toContain('nao-e-url');
      expect((e as Error).message).toMatch(/SUPABASE_PUBLISHABLE_KEY/);
      expect((e as Error).message).toMatch(/PORT/);
      expect((e as Error).message).toMatch(/WEB_ORIGIN/);
    }
  });

  const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', WEB_ORIGIN: 'https://web.test' };

  it('aceita os previews da Vercel no staging e o commit do Render', () => {
    expect(
      parseEnv({
        ...base,
        DEPLOY_ENV: 'staging',
        VERCEL_PREVIEW_PROJECT: 'rpgroup-web',
        VERCEL_PREVIEW_SCOPE: 'meu-time',
        RENDER_GIT_COMMIT: 'abc1234',
      }),
    ).toMatchObject({ DEPLOY_ENV: 'staging', VERCEL_PREVIEW_PROJECT: 'rpgroup-web', VERCEL_PREVIEW_SCOPE: 'meu-time', RENDER_GIT_COMMIT: 'abc1234' });
  });

  it('recusa previews da Vercel em produção', () => {
    expect(() =>
      parseEnv({ ...base, DEPLOY_ENV: 'production', VERCEL_PREVIEW_PROJECT: 'rpgroup-web', VERCEL_PREVIEW_SCOPE: 'meu-time' }),
    ).toThrow(/VERCEL_PREVIEW_PROJECT/);
    expect(() => parseEnv({ ...base, DEPLOY_ENV: 'production', VERCEL_PREVIEW_SCOPE: 'meu-time' })).toThrow();
  });

  it('exige projeto e escopo juntos', () => {
    expect(() => parseEnv({ ...base, DEPLOY_ENV: 'staging', VERCEL_PREVIEW_PROJECT: 'rpgroup-web' })).toThrow(/VERCEL_PREVIEW_SCOPE/);
    expect(() => parseEnv({ ...base, DEPLOY_ENV: 'staging', VERCEL_PREVIEW_SCOPE: 'meu-time' })).toThrow(/VERCEL_PREVIEW_PROJECT/);
  });

  const LLM = { LLM_API_URL: 'https://api.cloudflare.com/client/v4/accounts/abc/ai/v1/', LLM_API_KEY: 'token-secreto', LLM_MODEL: '@cf/openai/gpt-oss-120b' };

  it('aceita o provedor de LLM completo, sem a barra final do endereço', () => {
    expect(parseEnv({ ...base, ...LLM })).toMatchObject({ ...LLM, LLM_API_URL: 'https://api.cloudflare.com/client/v4/accounts/abc/ai/v1' });
    expect(parseEnv(base)).not.toHaveProperty('LLM_API_URL');
  });

  it.each([['LLM_API_URL'], ['LLM_API_KEY'], ['LLM_MODEL']])('recusa o provedor de LLM sem %s, sem mostrar o token', (missing) => {
    const partial = Object.fromEntries(Object.entries(LLM).filter(([key]) => key !== missing));
    expect(() => parseEnv({ ...base, ...partial })).toThrow(/LLM_API_URL/);
    expect(() => parseEnv({ ...base, ...partial })).not.toThrow(/token-secreto/);
  });

  it.each([
    ['ambiente desconhecido', { DEPLOY_ENV: 'prod' }, /DEPLOY_ENV/],
    ['projeto com caracteres de regex', { DEPLOY_ENV: 'staging', VERCEL_PREVIEW_PROJECT: 'a.*', VERCEL_PREVIEW_SCOPE: 'meu-time' }, /VERCEL_PREVIEW_PROJECT/],
    ['commit que não é hexadecimal', { RENDER_GIT_COMMIT: '<script>' }, /RENDER_GIT_COMMIT/],
  ])('recusa %s', (_case, extra, name) => {
    expect(() => parseEnv({ ...base, ...extra })).toThrow(name);
  });
});
