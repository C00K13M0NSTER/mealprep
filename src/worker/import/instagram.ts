/**
 * Reads the caption of a public Instagram post or reel from the link someone pasted.
 *
 * Instagram answers a plain request for a post with the data it publishes for link
 * previews (`og:title` holds the complete caption, `og:image` the cover) – the same data
 * a messenger shows when the link is shared. One request per pasted link, identified
 * with our own User-Agent; no login, no profile or feed access, no video download
 * (CLAUDE.md §2).
 *
 * This is best effort: Instagram sends part of the requests coming from Cloudflare to its
 * login page, and nearly all of them after many requests in a short time. The caller then
 * asks the user for screenshots or the pasted caption. Logging in with someone's Instagram
 * account to get around that is deliberately not built: it breaks Instagram's terms, risks
 * the account being locked and would mean storing the key to it.
 */

const TIMEOUT_MS = 12_000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'mealprep-link-preview/1.0 (private household recipe import; one request per pasted link)';

export type InstagramErrorKind = 'not_a_post' | 'blocked' | 'no_caption';

export class InstagramError extends Error {
  constructor(
    readonly kind: InstagramErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export interface InstagramPost {
  caption: string;
  /** Name shown on the profile, e.g. "Marie Walk". */
  author: string | null;
  /** Account name without the @. */
  handle: string | null;
  imageUrl: string | null;
  /** Link to the post without tracking parameters. */
  url: string;
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

const NAMED: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? match;
    const point = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
  });
}

/** `/p/<code>/`, `/reel/<code>/`, `/reels/<code>/`, `/tv/<code>/`, also behind an account name. */
export function parseInstagramUrl(link: string): { kind: 'p' | 'reel' | 'tv'; code: string } | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!/(^|\.)instagram\.com$/i.test(url.hostname)) return null;
  const match = /(?:^|\/)(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})(?:\/|$)/.exec(url.pathname);
  if (!match) return null;
  return { kind: match[1] === 'reels' ? 'reel' : (match[1] as 'p' | 'reel' | 'tv'), code: match[2] as string };
}

const meta = (html: string, property: string): string | null => {
  const match = new RegExp(`<meta[^>]+(?:property|name)="${property}"[^>]+content="([^"]*)"`, 'i').exec(html);
  return match ? decodeEntities(match[1] as string) : null;
};

/** Pulls caption and author out of the link-preview tags of a post page. */
export function parseInstagramPreview(html: string, url: string): InstagramPost {
  const title = meta(html, 'og:title');
  if (!title) throw new InstagramError('blocked', 'no preview data in the answer');
  // "Marie Walk auf Instagram: "caption"" – or "on Instagram" for other languages.
  const match = /^([\s\S]*?) (?:auf|on) Instagram: ["“„]([\s\S]*)["”“]\s*$/.exec(title);
  const caption = (match?.[2] ?? '').trim();
  if (!caption) throw new InstagramError('no_caption', 'post has no caption');
  const canonical = meta(html, 'og:url');
  let handle: string | null = null;
  try {
    const first = canonical ? new URL(canonical).pathname.split('/').filter(Boolean)[0] : undefined;
    if (first && !['p', 'reel', 'reels', 'tv'].includes(first)) handle = first;
  } catch {
    handle = null;
  }
  handle ??= / - ([A-Za-z0-9._]{1,30}) (?:am|on) /.exec(meta(html, 'og:description') ?? '')?.[1] ?? null;
  return { caption, author: match?.[1]?.trim() || null, handle, imageUrl: meta(html, 'og:image'), url };
}

async function readText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8');
  let text = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    text += decoder.decode(value, { stream: true });
    // The preview tags sit in the head: stop once it is complete or the page gets too long.
    if (text.includes('</head>') || total > MAX_HTML_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return text;
}

export async function fetchInstagramPost(
  link: string,
  // Not the bare global: called as a plain function it must not lose its `this`.
  fetcher: Fetcher = (input, init) => fetch(input, init),
): Promise<InstagramPost> {
  const post = parseInstagramUrl(link);
  if (!post) throw new InstagramError('not_a_post', 'not a link to a post or reel');
  const url = `https://www.instagram.com/${post.kind}/${post.code}/`;
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let response: Response;
    try {
      response = await fetcher(current, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html', 'Accept-Language': 'de-DE,de;q=0.9' },
        // Redirects are looked at one by one: to the post under its account name is fine, to the login is a refusal.
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new InstagramError('blocked', `instagram request failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
    if (response.ok) return parseInstagramPreview(await readText(response), url);
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    let next: URL | null;
    try {
      next = location ? new URL(location, current) : null;
    } catch {
      next = null;
    }
    if (!next || !/(^|\.)instagram\.com$/i.test(next.hostname) || !parseInstagramUrl(next.toString())) {
      // Only the path is reported: it tells a login wall from anything else and holds nothing personal.
      throw new InstagramError('blocked', `instagram answered ${response.status}${next ? ` to ${next.pathname.slice(0, 40)}` : ''}`);
    }
    current = `${next.origin}${next.pathname}`;
  }
  throw new InstagramError('blocked', 'instagram redirected too often');
}

/**
 * Whether a recipe read by the AI really stands in the caption: most of its ingredients
 * have to be named there. A caption that only advertises recipes ("comment SNACK and I
 * send you everything") otherwise comes back as an invented dish every few tries.
 */
export function captionHoldsRecipe(caption: string, ingredientNames: readonly string[]): boolean {
  const text = caption.toLowerCase();
  // The beginning of the first real word tolerates plural endings ("Kartoffel" / "Kartoffeln").
  const stems = ingredientNames.flatMap((name) => {
    const word = name.toLowerCase().match(/[a-zäöüß]{3,}/)?.[0];
    return word ? [word.slice(0, 5)] : [];
  });
  if (stems.length < 2) return false;
  const named = stems.filter((stem) => text.includes(stem)).length;
  return named >= Math.max(2, Math.ceil(stems.length * 0.6));
}