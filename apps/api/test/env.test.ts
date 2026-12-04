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
});
