import { extractedRecipeSchema, type ExtractedRecipe } from '../../shared/schemas';

export interface ParsedPageRecipe {
  recipe: ExtractedRecipe;
  imageUrl: string | null;
}

type Json = Record<string, unknown>;

const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

const text = (value: unknown): string =>
  typeof value === 'string'
    ? decodeEntities(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
    : typeof value === 'number'
      ? String(value)
      : '';

/** ISO-8601 duration ("PT1H20M") in minutes. */
export function parseDurationMin(value: unknown): number {
  if (typeof value !== 'string') return 0;
  const m = value.match(/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:\d+(?:\.\d+)?S)?)?$/i);
  if (!m) {
    const plain = value.match(/(\d+)\s*(min|minuten)/i);
    return plain ? Number(plain[1]) : 0;
  }
  return Math.round(Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0));
}

const firstNumber = (value: unknown): number | null => {
  const source = Array.isArray(value) ? value.map(text).join(' ') : text(value);
  const m = source.match(/\d+(?:[.,]\d+)?/);
  return m ? Number(m[0].replace(',', '.')) : null;
};

function isRecipe(node: unknown): node is Json {
  if (!node || typeof node !== 'object') return false;
  const type = (node as Json)['@type'];
  return type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'));
}

function findRecipe(node: unknown, depth = 0): Json | null {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findRecipe(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  if (isRecipe(node)) return node;
  const obj = node as Json;
  return findRecipe(obj['@graph'], depth + 1) ?? findRecipe(obj['mainEntity'], depth + 1) ?? findRecipe(obj['mainEntityOfPage'], depth + 1);
}

function instructions(value: unknown): string[] {
  if (!value) return [];
  if (typeof value === 'string') {
    return value
      .split(/<\/(?:p|li)>|\r?\n+/i)
      .map(text)
      .filter((s) => s.length > 2);
  }
  if (Array.isArray(value)) return value.flatMap(instructions);
  if (typeof value === 'object') {
    const obj = value as Json;
    if (obj['itemListElement']) return instructions(obj['itemListElement']);
    const step = text(obj['text']) || text(obj['name']);
    return step ? [step] : [];
  }
  return [];
}

function imageOf(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return imageOf(value[0]);
  if (value && typeof value === 'object') return imageOf((value as Json)['url']);
  return null;
}

function keywords(value: unknown): string[] {
  const list = Array.isArray(value) ? value.map(text) : text(value).split(',');
  return list.map((k) => k.trim()).filter((k) => k && k.length <= 40).slice(0, 8);
}

function fromSchemaOrg(node: Json): ParsedPageRecipe | null {
  const rawIngredients = node['recipeIngredient'] ?? node['ingredients'];
  const ingredients = (Array.isArray(rawIngredients) ? rawIngredients : rawIngredients ? [rawIngredients] : [])
    .map(text)
    .filter(Boolean)
    .map((name) => ({ name }));
  const steps = instructions(node['recipeInstructions']);
  const nutrition = (node['nutrition'] ?? {}) as Json;
  const prep = parseDurationMin(node['prepTime']);
  const cook = parseDurationMin(node['cookTime']);
  const total = parseDurationMin(node['totalTime']);

  const candidate = {
    title: text(node['name']),
    description: text(node['description']).slice(0, 600),
    servings: firstNumber(node['recipeYield']) ?? 4,
    prepMin: prep || (total && !cook ? total : 0),
    cookMin: cook || (total && prep ? Math.max(0, total - prep) : 0),
    cuisine: text(Array.isArray(node['recipeCuisine']) ? node['recipeCuisine'][0] : node['recipeCuisine']) || null,
    tags: keywords(node['keywords']),
    kcal: firstNumber(nutrition['calories']),
    proteinG: firstNumber(nutrition['proteinContent']),
    carbsG: firstNumber(nutrition['carbohydrateContent']),
    fatG: firstNumber(nutrition['fatContent']),
    ingredients,
    steps,
  };
  const parsed = extractedRecipeSchema.safeParse(candidate);
  return parsed.success ? { recipe: parsed.data, imageUrl: imageOf(node['image']) } : null;
}

/** Reads a schema.org `Recipe` from `application/ld+json` blocks. */
export function parseJsonLdRecipe(html: string): ParsedPageRecipe | null {
  const blocks = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const block of blocks) {
    let data: unknown;
    try {
      data = JSON.parse((block[1] ?? '').trim());
    } catch {
      continue;
    }
    const node = findRecipe(data);
    const result = node ? fromSchemaOrg(node) : null;
    if (result) return result;
  }
  return null;
}

/** Fallback: schema.org microdata (`itemprop="recipeIngredient"` …). */
export function parseMicrodataRecipe(html: string): ParsedPageRecipe | null {
  if (!/itemtype=["']https?:\/\/schema\.org\/Recipe["']/i.test(html)) return null;
  const props = (name: string): string[] => {
    const out: string[] = [];
    const pattern = new RegExp(
      `<([a-z0-9]+)[^>]*itemprop=["']${name}["'][^>]*?(?:content=["']([^"']*)["'][^>]*)?>([\\s\\S]*?)<\\/\\1>`,
      'gi',
    );
    for (const m of html.matchAll(pattern)) {
      const value = text(m[2] || m[3] || '');
      if (value) out.push(value);
    }
    return out;
  };
  const meta = (name: string): string | null => {
    const m = html.match(new RegExp(`<meta[^>]*itemprop=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i'));
    return m ? decodeEntities(m[1] ?? '') : null;
  };
  const node: Json = {
    '@type': 'Recipe',
    name: props('name')[0] ?? meta('name') ?? '',
    description: props('description')[0] ?? meta('description') ?? '',
    recipeIngredient: [...props('recipeIngredient'), ...props('ingredients')],
    recipeInstructions: props('recipeInstructions').length ? props('recipeInstructions') : props('step'),
    recipeYield: props('recipeYield')[0] ?? meta('recipeYield') ?? '',
    prepTime: meta('prepTime') ?? '',
    cookTime: meta('cookTime') ?? '',
    totalTime: meta('totalTime') ?? '',
    image: html.match(/<img[^>]*itemprop=["']image["'][^>]*src=["']([^"']+)["']/i)?.[1] ?? meta('image'),
  };
  return fromSchemaOrg(node);
}
