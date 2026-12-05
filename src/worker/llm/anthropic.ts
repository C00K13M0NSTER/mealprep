import { LlmError, type LlmProvider, type LlmRequest } from './provider';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
const DEFAULT_MODEL = 'claude-sonnet-4-5';
const TIMEOUT_MS = 90_000;

interface MessagesResponse {
  content?: { type: string; text?: string }[];
  error?: { type?: string; message?: string };
}

export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  readonly supportsVision = true;

  constructor(
    private readonly apiKey: string,
    private readonly model: string = DEFAULT_MODEL,
  ) {}

  async complete(request: LlmRequest): Promise<string> {
    const content = [
      ...(request.images ?? []).map((image) => ({
        type: 'image' as const,
        source: { type: 'base64' as const, media_type: image.mediaType, data: image.base64 },
      })),
      { type: 'text' as const, text: request.prompt },
    ];
    let response: Response;
    try {
      response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': API_VERSION,
        },
        body: JSON.stringify({
          model: this.model || DEFAULT_MODEL,
          max_tokens: request.maxTokens ?? 4000,
          system: request.system,
          messages: [{ role: 'user', content }],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new LlmError(`Anthropic request failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
    const body = (await response.json().catch(() => ({}))) as MessagesResponse;
    if (!response.ok) {
      // The error type is safe to log; the key never appears in it.
      throw new LlmError(`Anthropic responded ${response.status} (${body.error?.type ?? 'error'})`);
    }
    const text = (body.content ?? [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text ?? '')
      .join('');
    if (!text) throw new LlmError('Anthropic returned an empty answer');
    return text;
  }
}
