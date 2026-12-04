import { describe, expect, it } from 'vitest';
import { checkDbUrl } from './check-db-url.ts';

const STAGING = 'aaaaaaaaaaaaaaaaaaaa';
const PROD = 'bbbbbbbbbbbbbbbbbbbb';
const HOST = 'aws-0-us-east-1.pooler.supabase.com';
const SECRET = 'senha-secreta';

function url(ref: string, overrides: { scheme?: string; password?: string; host?: string; port?: string; db?: string } = {}) {
  const { scheme = 'postgresql', password = SECRET, host = HOST, port = '5432', db = 'postgres' } = overrides;
  return `${scheme}://postgres.${ref}:${password}@${host}:${port}/${db}`;
}

describe('checkDbUrl', () => {
  it('aceita a string do session pooler do projeto esperado', () => {
    expect(checkDbUrl(url(STAGING), STAGING)).toEqual([]);
  });

  it('aceita o esquema postgres://', () => {
    expect(checkDbUrl(url(STAGING, { scheme: 'postgres' }), STAGING)).toEqual([]);
  });

  it('recusa a string de outro projeto (segredos trocados entre ambientes)', () => {
    expect(checkDbUrl(url(PROD), STAGING)).toEqual([`o usuário não é o do projeto esperado (postgres.${STAGING}).`]);
    expect(checkDbUrl(url(STAGING), PROD)).toHaveLength(1);
  });

  it('recusa um usuário que só contém o ref', () => {
    expect(checkDbUrl(url(`${STAGING}x`), STAGING)).toHaveLength(1);
    expect(checkDbUrl(`postgresql://postgres:${SECRET}@${HOST}:5432/postgres`, STAGING)).toHaveLength(1);
  });

  it('recusa a conexão direta, o transaction pooler e outro banco', () => {
    expect(checkDbUrl(url(STAGING, { host: `db.${STAGING}.supabase.co` }), STAGING)).toEqual(['o host não é o pooler do Supabase.']);
    expect(checkDbUrl(url(STAGING, { host: `${HOST}.evil.test` }), STAGING)).toEqual(['o host não é o pooler do Supabase.']);
    expect(checkDbUrl(url(STAGING, { port: '6543' }), STAGING)).toEqual(['a porta não é a do session pooler (5432).']);
    expect(checkDbUrl(url(STAGING, { db: 'outro' }), STAGING)).toEqual(['o banco não é postgres.']);
  });

  it('recusa esquema errado e senha vazia', () => {
    expect(checkDbUrl(url(STAGING, { scheme: 'mysql' }), STAGING)).toEqual(['o esquema não é postgresql://.']);
    expect(checkDbUrl(`postgresql://postgres.${STAGING}@${HOST}:5432/postgres`, STAGING)).toEqual(['a senha está vazia.']);
  });

  it('recusa valores ausentes ou inválidos', () => {
    expect(checkDbUrl(undefined, STAGING)).toEqual(['SUPABASE_DB_URL ausente.']);
    expect(checkDbUrl('não é url', STAGING)).toEqual(['SUPABASE_DB_URL não é uma URL válida.']);
    expect(checkDbUrl(url(STAGING), undefined)).toEqual(['EXPECTED_PROJECT_REF ausente ou inválido.']);
    expect(checkDbUrl(url(STAGING), 'curto')).toEqual(['EXPECTED_PROJECT_REF ausente ou inválido.']);
  });

  it('nunca devolve a senha nas mensagens', () => {
    const cases = [url(PROD), url(STAGING, { host: 'x.test', port: '1', db: 'y', scheme: 'mysql' }), 'não é url'];
    for (const value of cases) {
      for (const problem of checkDbUrl(value, STAGING)) expect(problem).not.toContain(SECRET);
    }
  });
});
