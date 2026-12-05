import type { AppEnv } from '../env';
import { AnthropicProvider } from './anthropic';
import type { LlmProvider } from './provider';
import { WorkersAiProvider } from './workers-ai';

export { LlmError, type LlmImage, type LlmProvider, type LlmRequest } from './provider';

/**
 * Picks the provider from `LLM_PROVIDER`:
 * - `anthropic` / `workers-ai`: that provider (null if it is not configured)
 * - `builtin`: no LLM, the rule-based generator is used
 * - `auto` (default): Anthropic when a key is set, else Workers AI when bound, else none
 */
export function createLlmProvider(env: AppEnv): LlmProvider | null {
  const choice = (env.LLM_PROVIDER ?? 'auto').toLowerCase();
  const anthropic = () => (env.ANTHROPIC_API_KEY ? new AnthropicProvider(env.ANTHROPIC_API_KEY, env.ANTHROPIC_MODEL) : null);
  const workersAi = () => (env.AI ? new WorkersAiProvider(env.AI, env.WORKERS_AI_MODEL, env.WORKERS_AI_VISION_MODEL) : null);
  switch (choice) {
    case 'builtin':
    case 'none':
      return null;
    case 'anthropic':
      return anthropic();
    case 'workers-ai':
      return workersAi();
    default:
      return anthropic() ?? workersAi();
  }
}
