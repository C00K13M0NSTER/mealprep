import type { CatalogIngredient } from './catalog';
import type { IngredientTag, UnitKey } from './domain';
import { parseUnit } from './units';

export interface ParsedIngredientLine {
  qty: number | null;
  unit: UnitKey | null;
  name: string;
  note: string | null;
}

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

function parseNumber(token: string): number | null {
  const t = token.trim();
  if (!t) return null;
  if (t in FRACTIONS) return FRACTIONS[t] ?? null;
  const mixed = t.match(/^(\d+)\s*([½¼¾⅓⅔⅛])$/);
  if (mixed) return Number(mixed[1]) + (FRACTIONS[mixed[2] ?? ''] ?? 0);
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const d = Number(frac[2]);
    return d ? Number(frac[1]) / d : null;
  }
  const range = t.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)$/);
  if (range) return (toFloat(range[1]) + toFloat(range[2])) / 2;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return toFloat(t);
  return null;
}

function toFloat(s: string | undefined): number {
  return Number((s ?? '').replace(',', '.'));
}

/** Parses lines such as "200 g Hähnchenbrust, gewürfelt" or "1/2 Bund Petersilie". */
export function parseIngredientLine(line: string): ParsedIngredientLine {
  let text = line
    .replace(/^[\s•*·–-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  let note: string | null = null;

  const paren = text.match(/\(([^)]*)\)/);
  if (paren) {
    note = paren[1]?.trim() || null;
    text = text.replace(paren[0], ' ').replace(/\s+/g, ' ').trim();
  }
  const comma = text.indexOf(',');
  // A comma inside the leading number ("1,5 kg") is not a note separator.
  if (comma > 0 && !/^\d+,\d/.test(text.slice(comma - 1))) {
    const tail = text.slice(comma + 1).trim();
    if (tail) note = note ? `${tail}; ${note}` : tail;
    text = text.slice(0, comma).trim();
  }

  let qty: number | null = null;
  let unit: UnitKey | null = null;

  const numMatch = text.match(
    /^(\d+\s*[½¼¾⅓⅔⅛]|[½¼¾⅓⅔⅛]|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?\s*[-–]\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*/,
  );
  if (numMatch) {
    qty = parseNumber(numMatch[1] ?? '');
    text = text.slice(numMatch[0].length).trim();
    // "200g Mehl" / "2 EL Öl" – the unit is the next token (possibly glued to the number).
    const unitMatch = text.match(/^([A-Za-zÄÖÜäöüß]+)\.?(?=\s|$)/);
    if (unitMatch) {
      const parsed = parseUnit(unitMatch[1]);
      const rest = text.slice(unitMatch[0].length).trim();
      if (parsed && rest) {
        unit = parsed.unit;
        if (qty !== null) qty *= parsed.factor;
        text = rest;
      }
    }
  } else {
    const leadingUnit = text.match(/^(etwas|eine prise|prise)\s+/i);
    if (leadingUnit) {
      if (/prise/i.test(leadingUnit[1] ?? '')) {
        qty = 1;
        unit = 'prise';
      }
      text = text.slice(leadingUnit[0].length).trim();
    }
  }

  return { qty, unit, name: text.trim(), note };
}

const FILLER_WORDS = new Set([
  'frisch',
  'frische',
  'frischer',
  'frisches',
  'frischen',
  'gehackt',
  'gehackte',
  'gehackter',
  'gewürfelt',
  'gewürfelte',
  'gerieben',
  'geriebener',
  'geriebene',
  'klein',
  'kleine',
  'kleiner',
  'kleines',
  'groß',
  'große',
  'großer',
  'großes',
  'mittelgroß',
  'mittelgroße',
  'reif',
  'reife',
  'getrocknet',
  'getrocknete',
  'gemahlen',
  'gemahlener',
  'tk',
  'bio',
  'ca',
  'etwas',
  'nach',
  'geschmack',
  'zum',
  'braten',
  'abschmecken',
  'optional',
  'oder',
  'und',
  'fein',
  'grob',
  'dünn',
  'in',
  'scheiben',
  'würfel',
  'würfeln',
  'streifen',
  'stücke',
  'stücken',
  'geschält',
  'entkernt',
  'halbiert',
  'gewaschen',
  'abgetropft',
  'natur',
  'mild',
  'milde',
  'rot',
  'rote',
  'roter',
  'gelb',
  'gelbe',
  'grün',
  'grüne',
]);

export function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-zäöüß\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stems(word: string): string[] {
  const out = [word];
  for (const suffix of ['en', 'n', 'e', 's', 'er']) {
    if (word.length > suffix.length + 3 && word.endsWith(suffix)) out.push(word.slice(0, -suffix.length));
  }
  return out;
}

export interface CatalogIndex {
  byId: Map<string, CatalogIngredient>;
  /** normalized term → ingredient id */
  terms: Map<string, string>;
  /** terms sorted by length (longest first) for compound matching */
  sortedTerms: string[];
}

function buildTerms(catalog: readonly CatalogIngredient[]): Pick<CatalogIndex, 'terms' | 'sortedTerms'> {
  const terms = new Map<string, string>();
  const add = (term: string, id: string) => {
    const key = normalizeName(term);
    if (key && !terms.has(key)) terms.set(key, id);
  };
  for (const item of catalog) add(item.name, item.id);
  // Names win over synonyms, exact entries win over stems.
  for (const item of catalog) for (const syn of item.synonyms) add(syn, item.id);
  for (const item of catalog) {
    for (const term of [item.name, ...item.synonyms]) {
      for (const stem of stems(normalizeName(term))) add(stem, item.id);
    }
  }
  const sortedTerms = [...terms.keys()].sort((a, b) => b.length - a.length);
  return { terms, sortedTerms };
}

export function buildCatalogIndex(catalog: readonly CatalogIngredient[]): CatalogIndex {
  // The term index takes a few milliseconds to build and only free-text matching needs
  // it, so it is built on first use; most requests only look ingredients up by id.
  let matching: Pick<CatalogIndex, 'terms' | 'sortedTerms'> | null = null;
  const lazy = () => (matching ??= buildTerms(catalog));
  return {
    byId: new Map(catalog.map((item) => [item.id, item])),
    get terms() {
      return lazy().terms;
    },
    get sortedTerms() {
      return lazy().sortedTerms;
    },
  };
}

/** Maps a free-text ingredient name to a catalog id, or null when nothing fits. */
export function matchIngredient(rawName: string, index: CatalogIndex): string | null {
  const name = normalizeName(rawName);
  if (!name) return null;
  const direct = index.terms.get(name);
  if (direct) return direct;

  const words = name.split(/[\s-]+/).filter((w) => w && !FILLER_WORDS.has(w));
  const cleaned = words.join(' ');
  const cleanedHit = index.terms.get(cleaned);
  if (cleanedHit) return cleanedHit;

  // Longest contiguous word sequence that is a known term.
  for (let len = Math.min(words.length, 4); len >= 1; len--) {
    for (let start = 0; start + len <= words.length; start++) {
      const phrase = words.slice(start, start + len).join(' ');
      const hit = index.terms.get(phrase);
      if (hit) return hit;
      if (len === 1) {
        for (const stem of stems(phrase)) {
          const stemHit = index.terms.get(stem);
          if (stemHit) return stemHit;
        }
      }
    }
  }

  // German compounds: "Cherrytomaten" → "tomaten". Only reasonably long terms qualify.
  for (const word of words) {
    for (const term of index.sortedTerms) {
      if (term.length >= 5 && !term.includes(' ') && word.length > term.length && word.endsWith(term)) {
        return index.terms.get(term) ?? null;
      }
    }
  }
  return null;
}

/**
 * Keyword safety net for ingredients that could not be mapped to the catalog:
 * infers filter-relevant tags from the raw name so allergies are still respected.
 */
const KEYWORD_TAGS: [RegExp, IngredientTag[]][] = [
  [/hähnchen|huhn|pute|truthahn|geflügel|ente|chicken/, ['meat', 'poultry']],
  [/schwein|speck|bacon|schinken|salami|chorizo|bratwurst|wurst|kassler|mett/, ['meat', 'pork']],
  [/rind|beef|steak|kalb|bresaola/, ['meat', 'beef']],
  [/lamm/, ['meat', 'lamb']],
  [/hackfleisch|gulasch|fleisch|wild|hirsch|reh/, ['meat']],
  [/lachs|thunfisch|kabeljau|forelle|fisch|sardelle|hering|makrele|zander|seelachs|dorade/, ['fish']],
  [/garnele|shrimp|scampi|krabbe|muschel|tintenfisch|calamari|hummer|meeresfrücht/, ['seafood']],
  [/milch|sahne|käse|joghurt|quark|butter|schmand|crème|creme fra|mozzarella|parmesan|feta|ricotta|mascarpone|skyr/, ['dairy']],
  [/\bei\b|eier|eigelb|eiweiß|mayonnaise/, ['egg']],
  [/weizen|mehl|nudel|pasta|spaghetti|brot|brötchen|toast|couscous|bulgur|dinkel|roggen|gerste|paniermehl|semmel|tortilla|wrap|blätterteig/, ['gluten']],
  [/mandel|walnuss|walnüsse|haselnuss|haselnüsse|cashew|pistazie|pekan|paranuss|macadamia|pinienkern/, ['nuts']],
  [/erdnuss|erdnüsse/, ['peanut']],
  [/soja|tofu|tempeh|edamame/, ['soy']],
  [/sonnenblumenöl|rapsöl|maiskeimöl|sojaöl|margarine|pflanzenöl/, ['seed_oil']],
  [/wein|bier|rum|likör|wodka|sherry|cognac/, ['alcohol']],
  [/honig|gelatine/, ['animal']],
  [/zwiebel|knoblauch|lauch|porree/, ['high_fodmap']],
];

export function inferTagsFromName(rawName: string): IngredientTag[] {
  const name = rawName.toLowerCase();
  const tags = new Set<IngredientTag>();
  // Plant-based "milks" and "butters" are not dairy.
  const plantBased = /kokos|hafer|mandel|soja|reis|erdnuss|cashew|pflanz|vegan/.test(name);
  for (const [pattern, patternTags] of KEYWORD_TAGS) {
    if (!pattern.test(name)) continue;
    for (const tag of patternTags) {
      if (tag === 'dairy' && plantBased) continue;
      tags.add(tag);
    }
  }
  return [...tags];
}
