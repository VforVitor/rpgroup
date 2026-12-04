import { describe, expect, it } from 'vitest';
import { buildCsp } from '../csp.ts';

const csp = buildCsp({ supabaseUrl: 'https://abc.supabase.co/', apiUrl: 'https://api.test/v1' });
const directive = (name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `));

describe('buildCsp', () => {
  it('libera conexões só para a própria origem, o Supabase e a API', () => {
    expect(directive('connect-src')).toBe("connect-src 'self' https://abc.supabase.co https://api.test");
  });

  it('carrega scripts, estilos e imagens só da própria origem (ADR-37)', () => {
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(directive('script-src')).toBe("script-src 'self'");
    expect(directive('style-src')).toBe("style-src 'self'");
    expect(directive('img-src')).toBe("img-src 'self' data:");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|\*/);
  });

  it('bloqueia plugins, troca de base e envio de formulário para fora', () => {
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'none'");
    expect(directive('form-action')).toBe("form-action 'self'");
  });

  it('recusa URLs inválidas em vez de gerar uma política quebrada', () => {
    expect(() => buildCsp({ supabaseUrl: 'nao-e-url', apiUrl: 'https://api.test' })).toThrow();
  });
});
