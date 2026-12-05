import { Hono } from 'hono';
import { formatWeekRange } from '../../shared/dates';
import { formatAmount } from '../../shared/units';
import { verifyToken } from '../crypto';
import { createDb } from '../db/client';
import { loadCatalog } from '../db/global';
import { createRepos } from '../db/repos';
import type { AppContext } from '../env';
import { EXPORT_PURPOSE, type ExportToken } from './bring';

export const exportRoutes = new Hono<AppContext>();

const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Public but signed and short-lived (CLAUDE.md §4, §8.3): the only route besides /login,
 * /health and static assets that needs no PIN. It contains nothing but the open items of
 * one week's shopping list, as schema.org Recipe (JSON-LD and microdata) for Bring!.
 */
exportRoutes.get('/export/bring/:token', async (c) => {
  const payload = await verifyToken<ExportToken>(c.req.param('token'), c.env.SESSION_SECRET, EXPORT_PURPOSE);
  if (!payload) {
    return c.html('<!doctype html><meta charset="utf-8"><title>Link abgelaufen</title><p>Dieser Link ist abgelaufen oder ungültig.</p>', 410);
  }
  const db = createDb(c.env.DB);
  const repos = createRepos(db, payload.tenantId);
  const plan = await repos.plans.getById(payload.planId);
  const list = plan ? await repos.shopping.getList(plan.id) : null;
  if (!plan || !list) {
    return c.html('<!doctype html><meta charset="utf-8"><title>Nicht gefunden</title><p>Diese Einkaufsliste gibt es nicht mehr.</p>', 404);
  }
  const [items, catalog, overrides] = await Promise.all([repos.shopping.items(list.id), loadCatalog(db), repos.overrides.list()]);
  const bringNames = new Map(catalog.items.map((i) => [i.id, i.bringName]));
  for (const o of overrides) if (o.bringName) bringNames.set(o.ingredientId, o.bringName);

  const ingredients = items
    .filter((i) => i.checked === 0)
    .map((i) => {
      const name = (i.ingredientId && bringNames.get(i.ingredientId)) || i.name;
      const amount = formatAmount(i.qty, i.unit);
      return amount ? `${amount} ${name}` : name;
    });
  const title = `Wocheneinkauf ${formatWeekRange(plan.weekStart)}`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: title,
    author: { '@type': 'Organization', name: c.env.APP_NAME ?? 'Mealprep' },
    recipeYield: '1',
    recipeIngredient: ingredients,
  };

  const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex,nofollow">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
</head>
<body>
<div itemscope itemtype="http://schema.org/Recipe">
<h1 itemprop="name">${escapeHtml(title)}</h1>
<span itemprop="yield" hidden>1</span>
<ul>
${ingredients.map((i) => `<li itemprop="ingredients">${escapeHtml(i)}</li>`).join('\n')}
</ul>
</div>
</body>
</html>`;
  return c.html(html, 200, {
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
  });
});
