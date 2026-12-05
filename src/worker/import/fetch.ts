import { MAX_IMAGE_BYTES } from '../db/repos/images';
import { HttpError } from '../middleware/errors';

const MAX_HTML_BYTES = 2_500_000;
const TIMEOUT_MS = 12_000;

/** Rejects URLs that do not point to a public web host (basic SSRF guard). */
export function assertPublicUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Bitte eine gültige URL eingeben.', 'bad_request');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new HttpError(400, 'Es werden nur http- und https-Adressen unterstützt.', 'bad_request');
  }
  const host = url.hostname.toLowerCase();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
  const privateName = host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.');
  if (isIp || privateName) {
    throw new HttpError(400, 'Diese Adresse kann nicht importiert werden.', 'bad_request');
  }
  return url;
}

/** Reads at most `maxBytes`; a longer body is cut off there, or dropped entirely when `rejectOversize` is set. */
async function readLimited(response: Response, maxBytes: number, rejectOversize = false): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      if (rejectOversize) return new Uint8Array(0);
      break;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Loads one recipe page on behalf of the user (single request, no crawling). */
export async function fetchPage(rawUrl: string): Promise<{ html: string; finalUrl: string }> {
  const url = assertPublicUrl(rawUrl);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MealprepRecipeImport/1.0; private household use)',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.5',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new HttpError(502, 'Die Seite konnte nicht geladen werden. Füge den Rezepttext stattdessen als Text ein.', 'fetch_failed');
  }
  if (!response.ok) {
    throw new HttpError(
      502,
      `Die Seite hat mit Status ${response.status} geantwortet. Füge den Rezepttext stattdessen als Text ein.`,
      'fetch_failed',
    );
  }
  const bytes = await readLimited(response, MAX_HTML_BYTES);
  return { html: new TextDecoder('utf-8').decode(bytes), finalUrl: response.url || url.toString() };
}

/**
 * Downloads the recipe photo so it can be stored privately for the household.
 * Null when there is no usable image, including one that is too large to store.
 */
export async function fetchImage(rawUrl: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string } | null> {
  try {
    const url = assertPublicUrl(rawUrl);
    const response = await fetch(url.toString(), { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
    if (!response.ok || !/^image\/(jpeg|png|webp|avif)$/.test(contentType)) return null;
    // A cut-off image would be broken, so an oversized one is skipped instead.
    const bytes = await readLimited(response, MAX_IMAGE_BYTES, true);
    return bytes.byteLength ? { bytes, contentType } : null;
  } catch {
    return null;
  }
}

/** Strips markup so a page can be handed to the LLM as plain text. */
export function htmlToText(html: string, maxChars = 14_000): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n+/g, '\n')
    .trim()
    .slice(0, maxChars);
}
