import { LlmError, type LlmProvider, type LlmRequest } from './provider';

const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const DEFAULT_VISION_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

type RunOutput = {
  response?: unknown;
  choices?: { message?: { content?: string } }[];
};

export class WorkersAiProvider implements LlmProvider {
  readonly name = 'workers-ai';
  readonly supportsVision = true;

  constructor(
    private readonly ai: Ai,
    private readonly model: string = DEFAULT_MODEL,
    private readonly visionModel: string = DEFAULT_VISION_MODEL,
  ) {}

  async complete(request: LlmRequest): Promise<string> {
    const hasImages = !!request.images?.length;
    const userContent = hasImages
      ? [
          { type: 'text', text: request.prompt },
          ...(request.images ?? []).map((image) => ({
            type: 'image_url',
            image_url: { url: `data:${image.mediaType};base64,${image.base64}` },
          })),
        ]
      : request.prompt;
    let output: RunOutput;
    try {
      // Model names are configuration, so the typed model union cannot be used here.
      const run = this.ai.run.bind(this.ai) as unknown as (model: string, input: unknown) => Promise<RunOutput>;
      output = await run(hasImages ? this.visionModel || DEFAULT_VISION_MODEL : this.model || DEFAULT_MODEL, {
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: userContent },
        ],
        max_tokens: request.maxTokens ?? 4000,
        temperature: 0.7,
      });
    } catch (error) {
      throw new LlmError(`Workers AI request failed: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown'}`);
    }
    const text =
      typeof output.response === 'string'
        ? output.response
        : output.response && typeof output.response === 'object'
          ? JSON.stringify(output.response)
          : (output.choices?.[0]?.message?.content ?? '');
    if (!text) throw new LlmError('Workers AI returned an empty answer');
    return text;
  }
}
