import { describe, expect, it } from 'vitest';
import { createOriginMatcher } from '../src/origins.ts';

const WEB = 'https://rpgroup.vercel.app';
const preview = { project: 'rpgroup-web', scope: 'meu-time' };

describe('createOriginMatcher', () => {
  it('libera só a origem exata do frontend quando não há previews', () => {
    const allows = createOriginMatcher(WEB);
    expect(allows(WEB)).toBe(true);
    expect(allows(`${WEB}/`)).toBe(false);
    expect(allows('http://rpgroup.vercel.app')).toBe(false);
    expect(allows('https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app')).toBe(false);
  });

  it('libera os previews do projeto e do escopo configurados', () => {
    const allows = createOriginMatcher(WEB, preview);
    expect(allows(WEB)).toBe(true);
    expect(allows('https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app')).toBe(true);
    expect(allows('https://rpgroup-web-0zz9yy8xx-meu-time.vercel.app')).toBe(true);
  });

  it.each([
    ['http em vez de https', 'http://rpgroup-web-a1b2c3d4e-meu-time.vercel.app'],
    ['outro escopo', 'https://rpgroup-web-a1b2c3d4e-outro-time.vercel.app'],
    ['escopo que termina igual', 'https://rpgroup-web-a1b2c3d4e-x-meu-time.vercel.app'],
    ['outro projeto', 'https://outro-a1b2c3d4e-meu-time.vercel.app'],
    ['projeto com prefixo', 'https://evil-rpgroup-web-a1b2c3d4e-meu-time.vercel.app'],
    ['texto antes do esquema', 'https://evil.test?https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app'],
    ['hash com hífen', 'https://rpgroup-web-a1b2-c3d4-meu-time.vercel.app'],
    ['hash curto', 'https://rpgroup-web-a1b2c3d4-meu-time.vercel.app'],
    ['hash maiúsculo', 'https://rpgroup-web-A1B2C3D4E-meu-time.vercel.app'],
    ['URL de branch', 'https://rpgroup-web-git-main-meu-time.vercel.app'],
    ['sufixo extra', 'https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app.evil.test'],
    ['porta', 'https://rpgroup-web-a1b2c3d4e-meu-time.vercel.app:8443'],
    ['ponto no lugar do ponto literal', 'https://rpgroup-web-a1b2c3d4e-meu-timeXvercelXapp'],
    ['origem nula', 'null'],
    ['vazia', ''],
  ])('recusa %s', (_case, origin) => {
    expect(createOriginMatcher(WEB, preview)(origin)).toBe(false);
  });

  it('recusa projeto ou escopo que não sejam slugs', () => {
    expect(() => createOriginMatcher(WEB, { project: 'a.*', scope: 'meu-time' })).toThrow();
    expect(() => createOriginMatcher(WEB, { project: 'rpgroup-web', scope: 'x|y' })).toThrow();
  });
});
