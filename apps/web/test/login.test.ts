import { describe, expect, it } from 'vitest';
import { isCompleteCode, normalizeCode, normalizeEmail, sendCodeError, verifyCodeError } from '../src/login.ts';

describe('normalizeEmail', () => {
  it('tira espaços e passa para minúsculas', () => {
    expect(normalizeEmail('  Ana@RPGroup.TEST ')).toBe('ana@rpgroup.test');
  });
});

describe('normalizeCode', () => {
  it('mantém só os dígitos, no máximo 6', () => {
    expect(normalizeCode('12 34-56')).toBe('123456');
    expect(normalizeCode('1234567')).toBe('123456');
    expect(normalizeCode('abc')).toBe('');
  });
});

describe('isCompleteCode', () => {
  it('aceita exatamente 6 dígitos', () => {
    expect(isCompleteCode('012345')).toBe(true);
    expect(isCompleteCode('12345')).toBe(false);
    expect(isCompleteCode('1234567')).toBe(false);
    expect(isCompleteCode('12345a')).toBe(false);
  });
});

describe('mensagens de erro', () => {
  it('não mostram nada quando não há erro', () => {
    expect(sendCodeError(null)).toBeNull();
    expect(verifyCodeError(null)).toBeNull();
  });

  it('são genéricas e tratam o limite de tentativas à parte', () => {
    expect(sendCodeError({ status: 400 })).toBe('Não foi possível enviar o código. Tente de novo.');
    expect(sendCodeError({})).toBe('Não foi possível enviar o código. Tente de novo.');
    expect(verifyCodeError({ status: 403 })).toBe('Código inválido ou expirado. Use o código do e-mail mais recente ou toque em Reenviar código.');
    expect(sendCodeError({ status: 429 })).toMatch(/Muitas tentativas/);
    expect(verifyCodeError({ status: 429 })).toMatch(/Muitas tentativas/);
  });
});
