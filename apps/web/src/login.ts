// Regras do login por código (ADR-44), separadas da tela para serem testadas sozinhas.

export const CODE_LENGTH = 6;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Mantém só os dígitos: aceita o código colado com espaços ou hífen. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
}

export function isCompleteCode(code: string): boolean {
  return new RegExp(`^\\d{${String(CODE_LENGTH)}}$`).test(code);
}

type AuthFailure = { status?: number | undefined } | null;

/**
 * Mensagem mostrada ao usuário. Nunca repete a mensagem do Supabase, para não
 * revelar se o e-mail tem conta nem detalhes internos.
 */
export function sendCodeError(error: AuthFailure): string | null {
  if (!error) return null;
  if (error.status === 429) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
  return 'Não foi possível enviar o código. Tente de novo.';
}

export function verifyCodeError(error: AuthFailure): string | null {
  if (!error) return null;
  if (error.status === 429) return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
  // O Supabase devolve o mesmo erro (otp_expired) para código errado e vencido: a mensagem diz o que fazer.
  return 'Código inválido ou expirado. Use o código do e-mail mais recente ou toque em Reenviar código.';
}
