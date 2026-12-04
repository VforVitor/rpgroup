import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/env.ts';

const valid = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'pk',
  VITE_API_URL: 'http://localhost:3000/',
};

describe('parseEnv', () => {
  it('aceita a configuração válida e tira a barra final da URL da API', () => {
    expect(parseEnv(valid)).toEqual({
      supabaseUrl: 'http://127.0.0.1:54321',
      supabasePublishableKey: 'pk',
      apiUrl: 'http://localhost:3000',
    });
  });

  it('lista as variáveis com problema sem mostrar os valores', () => {
    const run = () => parseEnv({ VITE_SUPABASE_URL: 'nao-e-url', VITE_SUPABASE_PUBLISHABLE_KEY: 'pk' });
    expect(run).toThrow(/VITE_SUPABASE_URL/);
    expect(run).toThrow(/VITE_API_URL/);
    expect(run).not.toThrow(/nao-e-url/);
  });
});
