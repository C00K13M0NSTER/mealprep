import { describe, expect, it } from 'vitest';
import { assertPublicUrl, htmlToText } from '../src/worker/import/fetch';
import { parseDurationMin, parseJsonLdRecipe, parseMicrodataRecipe } from '../src/worker/import/jsonld';
import { ExtractionError, extractWithLlm } from '../src/worker/import/llm-extract';
import { detectSourceFromUrl, normalizeExtracted } from '../src/worker/import/normalize';
import { createLlmProvider, type LlmProvider, type LlmRequest } from '../src/worker/llm';
import type { AppEnv } from '../src/worker/env';
import { catalogIndex } from './fixtures';

const page = (jsonLd: unknown) => `<html><head><title>x</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head><body><h1>Rezept</h1></body></html>`;

const RECIPE = {
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Cremige Tomaten-Pasta',
  description: 'Schnelle Pasta f&uuml;r jeden Tag.',
  image: ['https://example.com/pasta.jpg'],
  recipeYield: '4 Portionen',
  prepTime: 'PT10M',
  cookTime: 'PT20M',
  recipeCuisine: 'Italienisch',
  keywords: 'Pasta, schnell, vegetarisch',
  nutrition: { '@type': 'NutritionInformation', calories: '520 kcal', proteinContent: '18 g', carbohydrateContent: '70,5 g', fatContent: '16 g' },
  recipeIngredient: ['400 g Nudeln', '500 g passierte Tomaten', '200 ml Sahne', '2 Zehen Knoblauch', 'Salz &amp; Pfeffer'],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Nudeln nach Packungsangabe kochen.' },
    { '@type': 'HowToSection', name: 'Sauce', itemListElement: [{ '@type': 'HowToStep', text: 'Knoblauch anbraten, Tomaten und Sahne zugeben und 10 Minuten köcheln lassen.' }] },
  ],
};

describe('JSON-LD import', () => {
  it('reads a schema.org Recipe including nutrition, times and nested instructions', () => {
    const parsed = parseJsonLdRecipe(page(RECIPE));
    expect(parsed?.imageUrl).toBe('https://example.com/pasta.jpg');
    expect(parsed?.recipe).toMatchObject({
      title: 'Cremige Tomaten-Pasta',
      servings: 4,
      prepMin: 10,
      cookMin: 20,
      cuisine: 'Italienisch',
      kcal: 520,
      proteinG: 18,
      carbsG: 70.5,
      fatG: 16,
    });
    expect(parsed?.recipe.ingredients.map((i) => i.name)).toEqual(['400 g Nudeln', '500 g passierte Tomaten', '200 ml Sahne', '2 Zehen Knoblauch', 'Salz & Pfeffer']);
    expect(parsed?.recipe.steps).toHaveLength(2);
    expect(parsed?.recipe.tags).toEqual(['Pasta', 'schnell', 'vegetarisch']);
  });

  it('finds the recipe inside @graph and next to other types', () => {
    const graph = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite', name: 'Blog' }, { ...RECIPE, '@type': ['Recipe', 'NewsArticle'] }] };
    expect(parseJsonLdRecipe(page(graph))?.recipe.title).toBe('Cremige Tomaten-Pasta');
    expect(parseJsonLdRecipe(page([{ '@type': 'BreadcrumbList' }, RECIPE]))?.recipe.title).toBe('Cremige Tomaten-Pasta');
  });

  it('returns null for pages without a usable recipe and survives broken JSON', () => {
    expect(parseJsonLdRecipe(page({ '@type': 'Article', name: 'Kein Rezept' }))).toBeNull();
    expect(parseJsonLdRecipe('<script type="application/ld+json">{ kaputt </script>')).toBeNull();
    expect(parseJsonLdRecipe(page({ '@type': 'Recipe', name: 'Ohne Zutaten' }))).toBeNull();
  });

  it('normalises the result into a recipe draft mapped to the catalog', () => {
    const parsed = parseJsonLdRecipe(page(RECIPE))!;
    const { recipe, warnings } = normalizeExtracted(parsed.recipe, catalogIndex, { source: 'web', sourceUrl: 'https://example.com/pasta', sourceRef: 'example.com' });
    expect(recipe.ingredients.slice(0, 4).map((i) => [i.ingredientId, i.qty, i.unit])).toEqual([
      ['nudeln', 400, 'g'],
      ['passierte_tomaten', 500, 'g'],
      ['sahne', 200, 'ml'],
      ['knoblauch', 2, 'zehe'],
    ]);
    expect(recipe).toMatchObject({ source: 'web', sourceUrl: 'https://example.com/pasta', sourceRef: 'example.com', cuisine: 'italian', kcal: 520 });
    expect(recipe.steps[1]?.timerSec).toBe(600);
    expect(warnings.length).toBeLessThanOrEqual(1);
  });

  it('parses ISO durations', () => {
    expect(parseDurationMin('PT1H20M')).toBe(80);
    expect(parseDurationMin('PT45M')).toBe(45);
    expect(parseDurationMin('P1DT2H')).toBe(1560);
    expect(parseDurationMin('30 Minuten')).toBe(30);
    expect(parseDurationMin(undefined)).toBe(0);
  });
});

describe('microdata fallback', () => {
  it('reads itemprop markup', () => {
    const html = `<div itemscope itemtype="https://schema.org/Recipe">
      <h1 itemprop="name">Kartoffelsuppe</h1>
      <meta itemprop="prepTime" content="PT15M"><meta itemprop="cookTime" content="PT30M">
      <span itemprop="recipeYield">4</span>
      <ul><li itemprop="recipeIngredient">800 g Kartoffeln</li><li itemprop="recipeIngredient">1 Zwiebel</li><li itemprop="recipeIngredient">1 l Gemüsebrühe</li></ul>
      <div itemprop="recipeInstructions">Alles würfeln und 30 Minuten kochen.</div></div>`;
    const parsed = parseMicrodataRecipe(html);
    expect(parsed?.recipe).toMatchObject({ title: 'Kartoffelsuppe', prepMin: 15, cookMin: 30, servings: 4 });
    expect(parsed?.recipe.ingredients).toHaveLength(3);
    expect(parseMicrodataRecipe('<div>kein Rezept</div>')).toBeNull();
  });
});

describe('import helpers', () => {
  it('detects the source from the URL', () => {
    expect(detectSourceFromUrl('https://mobile.kptncook.com/recipe/pinterest/x/123')).toBe('kptncook');
    expect(detectSourceFromUrl('https://www.instagram.com/p/abc/')).toBe('instagram');
    expect(detectSourceFromUrl('https://www.jamieoliver.com/recipes/x')).toBe('jamie');
    expect(detectSourceFromUrl('https://www.chefkoch.de/rezepte/1')).toBe('web');
    expect(detectSourceFromUrl('kaputt')).toBe('web');
  });

  it('only fetches public http(s) addresses', () => {
    expect(assertPublicUrl('https://www.chefkoch.de/rezepte/1').hostname).toBe('www.chefkoch.de');
    for (const url of ['ftp://example.com/x', 'http://localhost/x', 'http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://[::1]/x', 'http://nas/x', 'http://drucker.local/x', 'kein-link']) {
      expect(() => assertPublicUrl(url), url).toThrow();
    }
  });

  it('strips markup, scripts and navigation for the LLM fallback', () => {
    const text = htmlToText('<nav>Menü</nav><script>alert(1)</script><h1>Suppe</h1><p>200&nbsp;g Reis &amp; Salz</p><footer>Impressum</footer>');
    expect(text).toBe('Suppe\n200 g Reis & Salz');
  });
});

function fakeProvider(answers: string[]): LlmProvider & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    name: 'fake',
    supportsVision: true,
    requests,
    async complete(request) {
      requests.push(request);
      return answers[requests.length - 1] ?? '';
    },
  };
}

describe('LLM extraction', () => {
  const valid = JSON.stringify({ title: 'Ofen-Feta', servings: 2, ingredients: [{ name: 'Feta', qty: 200, unit: 'g' }], steps: ['Backen.'] });

  it('validates the answer against the schema', async () => {
    const llm = fakeProvider([`Gerne! \`\`\`json\n${valid}\n\`\`\``]);
    const recipe = await extractWithLlm(llm, { text: 'Feta in den Ofen …', hint: 'Instagram' });
    expect(recipe).toMatchObject({ title: 'Ofen-Feta', servings: 2 });
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]?.prompt).toContain('Instagram');
  });

  it('asks once more with the error, then gives up', async () => {
    const retry = fakeProvider(['{"title":"Ohne Zutaten","steps":["x"]}', valid]);
    await expect(extractWithLlm(retry, { text: 'irgendwas' })).resolves.toMatchObject({ title: 'Ofen-Feta' });
    expect(retry.requests).toHaveLength(2);
    expect(retry.requests[1]?.prompt).toContain('UNGÜLTIG');

    const hopeless = fakeProvider(['kein json', 'immer noch nicht']);
    await expect(extractWithLlm(hopeless, { text: 'irgendwas' })).rejects.toBeInstanceOf(ExtractionError);
    expect(hopeless.requests).toHaveLength(2);
  });

  it('passes photos to a vision-capable provider', async () => {
    const llm = fakeProvider([valid]);
    await extractWithLlm(llm, { images: [{ mediaType: 'image/jpeg', base64: 'AAAA' }], hint: 'Buch, S. 42' });
    expect(llm.requests[0]?.images).toHaveLength(1);
    expect(llm.requests[0]?.prompt).toContain('Buch, S. 42');
  });
});

describe('LLM provider selection', () => {
  const base = { LLM_PROVIDER: 'auto' } as AppEnv;
  const ai = {} as Ai;

  it('keeps the provider a deployment decision', () => {
    expect(createLlmProvider(base)).toBeNull();
    expect(createLlmProvider({ ...base, AI: ai })?.name).toBe('workers-ai');
    expect(createLlmProvider({ ...base, AI: ai, ANTHROPIC_API_KEY: 'k' })?.name).toBe('anthropic');
    expect(createLlmProvider({ ...base, AI: ai, ANTHROPIC_API_KEY: 'k', LLM_PROVIDER: 'workers-ai' })?.name).toBe('workers-ai');
    expect(createLlmProvider({ ...base, AI: ai, ANTHROPIC_API_KEY: 'k', LLM_PROVIDER: 'builtin' })).toBeNull();
    expect(createLlmProvider({ ...base, LLM_PROVIDER: 'anthropic' })).toBeNull();
  });
});
