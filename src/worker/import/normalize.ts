import type { SourceKey } from '../../shared/domain';

export { normalizeExtracted, type NormalizeMeta, type NormalizeResult } from '../../shared/normalize';

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Guesses the source from a URL so the right badge is pre-selected in the review step. */
export function detectSourceFromUrl(url: string): SourceKey {
  const host = hostOf(url);
  if (!host) return 'web';
  if (host.includes('kptncook')) return 'kptncook';
  if (host.includes('instagram.')) return 'instagram';
  if (host.includes('jamieoliver')) return 'jamie';
  if (host.includes('sizezero') || host.includes('size-zero')) return 'sizezero';
  return 'web';
}
