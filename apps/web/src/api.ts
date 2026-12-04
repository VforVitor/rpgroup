import { z } from 'zod';

const meSchema = z.object({ id: z.uuid(), displayName: z.string() });

export type Me = z.infer<typeof meSchema>;

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`A API respondeu com status ${String(status)}`);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Busca o perfil de quem está logado, enviando o JWT do próprio usuário. */
export async function fetchMe(apiUrl: string, accessToken: string, fetchFn: typeof fetch = fetch): Promise<Me> {
  const res = await fetchFn(`${apiUrl}/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new ApiError(res.status);
  // A resposta é validada antes de chegar à interface.
  return meSchema.parse(await res.json());
}
