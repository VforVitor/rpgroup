import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';

describe('parseEnv', () => {
  it('aceita a configuração válida e usa a porta padrão', () => {
    expect(parseEnv({ SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_PUBLISHABLE_KEY: 'pk' })).toEqual({
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: 'pk',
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
    }
  });
});
