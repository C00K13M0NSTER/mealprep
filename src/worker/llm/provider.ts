export interface LlmImage {
  /** e.g. image/jpeg */
  mediaType: string;
  base64: string;
}

export interface LlmRequest {
  system: string;
  prompt: string;
  images?: LlmImage[];
  maxTokens?: number;
}

/**
 * All AI access goes through this interface (CLAUDE.md §5), so the provider is a
 * deployment decision and not something the rest of the code knows about.
 */
export interface LlmProvider {
  readonly name: string;
  readonly supportsVision: boolean;
  complete(request: LlmRequest): Promise<string>;
}

export class LlmError extends Error {}
