import { z } from 'zod';

/**
 * Cliente de LLM no formato da OpenAI (ADR-52), com fetch e sem SDK. O provedor é a Cloudflare
 * Workers AI; trocar de provedor é mudar o endereço, o token e o modelo na configuração.
 *
 * Nunca repete a chamada sozinho (plano da Fase 3): uma falha volta para quem pediu, que decide se
 * tenta de novo. Nunca registra o conteúdo das mensagens nem da resposta.
 */

export type ChatMessage = { role: 'system' | 'user'; content: string };

export type ChatUsage = { promptTokens: number | null; completionTokens: number | null };

export type ChatResult =
  | { ok: true; content: string; usage: ChatUsage }
  /** rate_limited: o limite do plano gratuito acabou. unavailable: fora do ar ou sem resposta. */
  | { ok: false; error: 'rate_limited' | 'unavailable' | 'failed' };

export type ChatClient = { model: string; complete: (messages: ChatMessage[]) => Promise<ChatResult> };

type Options = { url: string; apiKey: string; model: string; fetchFn?: typeof fetch; timeoutMs?: number };

/**
 * A resposta pode trazer o texto que o modelo pensou antes de responder (reasoning) em outro
 * campo; só "content" interessa.
 */
const responseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ prompt_tokens: z.int().optional(), completion_tokens: z.int().optional() }).optional(),
});

/** Uma extração cabe com folga; sem isso, alguns provedores cortam a resposta em poucas centenas de tokens. */
const MAX_TOKENS = 4096;

export function openAiCompatibleClient({ url, apiKey, model, fetchFn = fetch, timeoutMs = 60_000 }: Options): ChatClient {
  return {
    model,
    async complete(messages) {
      let res: Response;
      try {
        res = await fetchFn(`${url}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, temperature: 0, max_tokens: MAX_TOKENS }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        // Rede fora, DNS ou tempo esgotado.
        return { ok: false, error: 'unavailable' };
      }
      if (res.status === 429) return { ok: false, error: 'rate_limited' };
      if (res.status >= 500) return { ok: false, error: 'unavailable' };
      if (!res.ok) return { ok: false, error: 'failed' };

      const body: unknown = await res.json().catch(() => null);
      const parsed = responseSchema.safeParse(body);
      const content = parsed.success ? parsed.data.choices[0]?.message.content : null;
      if (!parsed.success || content === null || content === undefined) return { ok: false, error: 'failed' };
      return {
        ok: true,
        content,
        usage: { promptTokens: parsed.data.usage?.prompt_tokens ?? null, completionTokens: parsed.data.usage?.completion_tokens ?? null },
      };
    },
  };
}
