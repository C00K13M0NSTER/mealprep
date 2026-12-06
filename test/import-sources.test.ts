import { describe, expect, it } from 'vitest';
import { captionHoldsRecipe, decodeEntities, fetchInstagramPost, parseInstagramPreview, parseInstagramUrl } from '../src/worker/import/instagram';
import {
  kptnCookToExtracted,
  parseKptnCookId,
  resolveKptnCookLink,
  toKptnCookTeaser,
  type KptnCookRecipe,
} from '../src/worker/integrations/kptncook/client';

/** Shaped like an answer of the KptnCook API (German, amounts for one serving). */
const KPTNCOOK: KptnCookRecipe = {
  _id: { $oid: '60211fd94400000209045acc' },
  uid: '6091be2',
  title: 'Pilz-Geschnetzeltes mit Kartoffelpüree',
  authorComment: 'Olé, olé, Kartoffelpüree!',
  preparationTime: 30,
  cookingTime: 0,
  recipeNutrition: { calories: 668, protein: 40, fat: 26, carbohydrates: 64 },
  activeTags: ['diet_high_protein', 'comfort_foot', 'main_dish'],
  imageList: [
    { type: 'blurred', url: 'https://images.kptncook.com/a.jpg' },
    { type: 'cover', url: 'https://images.kptncook.com/b.jpg' },
  ],
  ingredients: [
    { ingredient: { title: 'Salz', numberTitle: { singular: 'Salz', plural: 'Salz' } } },
    { quantity: 0.5, measure: 'Zehe(n)', ingredient: { title: 'Knoblauch', numberTitle: { singular: 'Knoblauch', plural: 'Knoblauch' } } },
    { quantity: 115, measure: 'g', ingredient: { title: 'Hühnerbrustfilet', numberTitle: { singular: 'Hühnerbrustfilet', plural: 'Hühnerbrustfilets' } } },
    { quantity: 0.5, measure: 'EL', ingredient: { title: 'Olivenöl' } },
  ],
  steps: [
    { title: 'Alles parat?', timers: [] },
    { title: 'Kartoffeln ca. <timer> kochen, bis sie gar sind.', timers: [{ minOrExact: 10, max: 15 }] },
    { title: 'Pilze <timer> braten, dann <timer> ruhen lassen.', timers: [{ minOrExact: 5 }, { minOrExact: 2 }] },
    { title: 'Servieren.', timers: [] },
  ],
};

describe('KptnCook import', () => {
  it('finds the recipe id in the links KptnCook hands out', () => {
    expect(parseKptnCookId('https://mobile.kptncook.com/recipe/pinterest/Pilz-Geschnetzeltes/6091be2?lang=de')).toEqual({ kind: 'uid', value: '6091be2' });
    expect(parseKptnCookId('https://app.kptncook.com/de/recipes/pilz-geschnetzeltes-mit-kartoffelpueree/37dad46e')).toEqual({ kind: 'uid', value: '37dad46e' });
    expect(parseKptnCookId('https://share.kptncook.com/tLoM/37dad46e')).toEqual({ kind: 'uid', value: '37dad46e' });
    expect(parseKptnCookId('https://mobile.kptncook.com/60211fd94400000209045acc')).toEqual({ kind: 'oid', value: '60211fd94400000209045acc' });
    expect(parseKptnCookId('https://app.kptncook.com/de/')).toBeNull();
    expect(parseKptnCookId('https://kptncook.example.com/x/6091be2')).toBeNull();
  });

  it('turns the app data into a recipe: two servings, units, timers, nutrition, cover picture', () => {
    const { recipe, imageUrl, uid } = kptnCookToExtracted(KPTNCOOK);
    expect(uid).toBe('6091be2');
    expect(recipe).toMatchObject({ title: 'Pilz-Geschnetzeltes mit Kartoffelpüree', description: 'Olé, olé, Kartoffelpüree!', servings: 2, prepMin: 30, cookMin: 0 });
    expect(recipe).toMatchObject({ kcal: 668, proteinG: 40, carbsG: 64, fatG: 26 });
    // Amounts are doubled for two servings; plural names follow the amount.
    expect(recipe.ingredients).toEqual([
      { name: 'Salz', qty: null, unit: null, note: null, ingredientId: null },
      { name: 'Knoblauch', qty: 1, unit: 'Zehe', note: null, ingredientId: null },
      { name: 'Hühnerbrustfilets', qty: 230, unit: 'g', note: null, ingredientId: null },
      { name: 'Olivenöl', qty: 1, unit: 'EL', note: null, ingredientId: null },
    ]);
    // "Alles parat?" is no step; the timer placeholders become readable times.
    expect(recipe.steps).toEqual([
      { text: 'Kartoffeln ca. 10–15 Min. kochen, bis sie gar sind.', timerSec: 600 },
      { text: 'Pilze 5 Min. braten, dann 2 Min. ruhen lassen.', timerSec: 300 },
      { text: 'Servieren.', timerSec: null },
    ]);
    expect(recipe.tags).toEqual(['Proteinreich', 'Soulfood', 'Schnell']);
    expect(imageUrl).toMatch(/^https:\/\/images\.kptncook\.com\/b\.jpg\?kptnkey=.+/);
    expect(toKptnCookTeaser(KPTNCOOK)).toMatchObject({ uid: '6091be2', totalMin: 30, kcal: 668, proteinG: 40 });
  });

  it('never sends the app key to a foreign image host', () => {
    const foreign = kptnCookToExtracted({ ...KPTNCOOK, imageList: [{ type: 'cover', url: 'https://images.example.org/b.jpg' }] });
    expect(foreign.imageUrl).toBeNull();
  });

  it('follows a short share link until a link with the recipe id turns up', async () => {
    const calls: string[] = [];
    const fetcher = async (input: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${new URL(input).host}${new URL(input).pathname}`);
      const url = new URL(input);
      if (url.pathname === '/recipes/search') {
        const [id] = JSON.parse(String(init?.body)) as [{ uid?: string }];
        return Response.json(id.uid === '6091be2' ? [KPTNCOOK] : []);
      }
      if (url.host === 'share.kptncook.com') return new Response(null, { status: 302, headers: { location: 'https://app.kptncook.com/de/recipes/pilz/6091be2' } });
      return new Response('', { status: 200 });
    };
    // "abcd1234" looks like an id, but KptnCook knows no recipe for it: the link is followed instead.
    const recipe = await resolveKptnCookLink('https://share.kptncook.com/abcd1234', fetcher);
    expect(recipe.uid).toBe('6091be2');
    expect(calls).toEqual(['POST mobile.kptncook.com/recipes/search', 'GET share.kptncook.com/abcd1234', 'POST mobile.kptncook.com/recipes/search']);
    await expect(resolveKptnCookLink('https://app.kptncook.com/de/', fetcher)).rejects.toMatchObject({ kind: 'not_found' });
  });
});

const page = (title: string, extra = '') =>
  `<html><head><meta property="og:title" content="${title}" /><meta property="og:image" content="https://scontent.cdninstagram.com/v/cover.jpg?x=1&amp;y=2" />` +
  `<meta property="og:url" content="https://www.instagram.com/therawberry/reel/DXHJYQCAik1/" />${extra}</head><body></body></html>`;

describe('Instagram import', () => {
  it('recognises links to posts and reels, with or without the account in front', () => {
    expect(parseInstagramUrl('https://www.instagram.com/reel/DXHJYQCAik1/?igsh=abc')).toEqual({ kind: 'reel', code: 'DXHJYQCAik1' });
    expect(parseInstagramUrl('https://www.instagram.com/reels/DXHJYQCAik1/')).toEqual({ kind: 'reel', code: 'DXHJYQCAik1' });
    expect(parseInstagramUrl('https://instagram.com/therawberry/p/DWsrXjwsUpA')).toEqual({ kind: 'p', code: 'DWsrXjwsUpA' });
    expect(parseInstagramUrl('https://www.instagram.com/therawberry/')).toBeNull();
    expect(parseInstagramUrl('https://instagram.com.evil.example/reel/DXHJYQCAik1/')).toBeNull();
  });

  it('reads the whole caption, the account and the cover from the link preview', () => {
    const caption = 'Kartoffel Zucchini Pfanne! &#x1f60d;\n\n800 g Kartoffeln\n6 Eier\n\n&#x2022; Gemüse waschen &amp; schneiden.\n#kartoffeln';
    const post = parseInstagramPreview(page(`Marie Walk auf Instagram: &quot;${caption}&quot;`), 'https://www.instagram.com/reel/DXHJYQCAik1/');
    expect(post.caption).toBe('Kartoffel Zucchini Pfanne! 😍\n\n800 g Kartoffeln\n6 Eier\n\n• Gemüse waschen & schneiden.\n#kartoffeln');
    expect(post).toMatchObject({ author: 'Marie Walk', handle: 'therawberry', url: 'https://www.instagram.com/reel/DXHJYQCAik1/' });
    expect(post.imageUrl).toBe('https://scontent.cdninstagram.com/v/cover.jpg?x=1&y=2');
    expect(decodeEntities('&#064;spacex &quot;ok&quot;')).toBe('@spacex "ok"');
  });

  it('accepts a recipe only when its ingredients stand in the caption', () => {
    const recipe = 'Für 4 Portionen brauchst du\n800 g Kartoffeln\n1 kleine Zucchini\n1 Zwiebel\n6 Eier\nEtwas frischer Dill\nSalz & Pfeffer\nÖl für die Pfanne';
    expect(captionHoldsRecipe(recipe, ['Kartoffel', 'Zucchini', 'Zwiebeln', 'Eier', 'Dill', 'Salz', 'Pfeffer', 'Öl'])).toBe(true);
    // A caption that only advertises recipes: whatever the AI makes of it is not in there.
    const teaser = '50 Snack-Rezepte, die deinen Alltag retten! Schnell gemacht, perfekt gegen Heißhunger. Kommentiere „SNACK“ und ich schicke dir alle Infos per DM!';
    expect(captionHoldsRecipe(teaser, ['Haferflocken', 'Datteln', 'Kakao', 'Mandeln'])).toBe(false);
    expect(captionHoldsRecipe(recipe, ['Kartoffeln'])).toBe(false);
  });

  it('tells a refusal from a post without text', async () => {
    expect(() => parseInstagramPreview('<html><head><title>Instagram</title></head></html>', 'u')).toThrowError(expect.objectContaining({ kind: 'blocked' }));
    expect(() => parseInstagramPreview(page('Marie Walk auf Instagram'), 'u')).toThrowError(expect.objectContaining({ kind: 'no_caption' }));

    const login = async () => new Response(null, { status: 302, headers: { location: 'https://www.instagram.com/accounts/login/' } });
    await expect(fetchInstagramPost('https://www.instagram.com/reel/DXHJYQCAik1/', login)).rejects.toMatchObject({ kind: 'blocked' });
    await expect(fetchInstagramPost('https://www.instagram.com/therawberry/', login)).rejects.toMatchObject({ kind: 'not_a_post' });

    const seen: string[] = [];
    const ok = async (input: string) => {
      seen.push(input);
      // Instagram sometimes first points to the post under its account name; that is no refusal.
      if (!input.includes('/therawberry/')) return new Response(null, { status: 302, headers: { location: 'https://www.instagram.com/therawberry/reel/DXHJYQCAik1/' } });
      return new Response(page('Marie Walk auf Instagram: &quot;Rezept: 200 g Reis kochen.&quot;'), { headers: { 'content-type': 'text/html' } });
    };
    const post = await fetchInstagramPost('https://www.instagram.com/therawberry/reel/DXHJYQCAik1/?utm_source=ig_web', ok);
    // Asked without the tracking parameters and without the account in the path.
    expect(seen).toEqual(['https://www.instagram.com/reel/DXHJYQCAik1/', 'https://www.instagram.com/therawberry/reel/DXHJYQCAik1/']);
    expect(post.caption).toBe('Rezept: 200 g Reis kochen.');
  });
});
