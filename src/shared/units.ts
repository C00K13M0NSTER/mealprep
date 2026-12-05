import type { BaseUnit, UnitKey } from './domain';

export interface UnitContext {
  defaultUnit: BaseUnit;
  gramsPerPiece: number | null;
}

const PIECE_UNITS: ReadonlySet<UnitKey> = new Set(['stk', 'bund', 'dose', 'pck']);

/** Approximate weight in grams (ml are treated as grams). Null when it cannot be derived. */
export function toGrams(qty: number, unit: UnitKey | null, ctx: UnitContext): number | null {
  switch (unit) {
    case 'g':
    case 'ml':
      return qty;
    case 'el':
      return qty * 15;
    case 'tl':
      return qty * 5;
    case 'prise':
      return qty * 0.5;
    case 'zehe':
      return qty * 5;
    case 'scheibe':
      return qty * 25;
    case 'becher':
      return qty * 200;
    case 'stk':
    case 'bund':
    case 'dose':
    case 'pck':
    case null:
      return ctx.gramsPerPiece ? qty * ctx.gramsPerPiece : null;
  }
}

/**
 * Converts a recipe quantity to the ingredient's base unit (g, ml or stk).
 * Returns null when no sensible conversion exists.
 */
export function toBaseQty(qty: number | null, unit: UnitKey | null, ctx: UnitContext): number | null {
  if (qty === null || !Number.isFinite(qty)) return null;
  if (ctx.defaultUnit === 'stk') {
    if (unit === null || PIECE_UNITS.has(unit)) return qty;
    const grams = toGrams(qty, unit, ctx);
    if (grams === null || !ctx.gramsPerPiece) return null;
    return grams / ctx.gramsPerPiece;
  }
  return toGrams(qty, unit, ctx);
}

/** Grams represented by a quantity in the ingredient's base unit. */
export function baseQtyToGrams(baseQty: number, ctx: UnitContext): number {
  if (ctx.defaultUnit === 'stk') return baseQty * (ctx.gramsPerPiece ?? 100);
  return baseQty;
}

const UNIT_ALIASES: Record<string, { unit: UnitKey; factor: number }> = {
  g: { unit: 'g', factor: 1 },
  gr: { unit: 'g', factor: 1 },
  gramm: { unit: 'g', factor: 1 },
  gram: { unit: 'g', factor: 1 },
  grams: { unit: 'g', factor: 1 },
  kg: { unit: 'g', factor: 1000 },
  kilo: { unit: 'g', factor: 1000 },
  kilogramm: { unit: 'g', factor: 1000 },
  mg: { unit: 'g', factor: 0.001 },
  oz: { unit: 'g', factor: 28.35 },
  lb: { unit: 'g', factor: 453.6 },
  ml: { unit: 'ml', factor: 1 },
  milliliter: { unit: 'ml', factor: 1 },
  cl: { unit: 'ml', factor: 10 },
  dl: { unit: 'ml', factor: 100 },
  l: { unit: 'ml', factor: 1000 },
  liter: { unit: 'ml', factor: 1000 },
  tasse: { unit: 'ml', factor: 250 },
  tassen: { unit: 'ml', factor: 250 },
  cup: { unit: 'ml', factor: 240 },
  cups: { unit: 'ml', factor: 240 },
  glas: { unit: 'ml', factor: 200 },
  el: { unit: 'el', factor: 1 },
  essl: { unit: 'el', factor: 1 },
  esslöffel: { unit: 'el', factor: 1 },
  tbsp: { unit: 'el', factor: 1 },
  tablespoon: { unit: 'el', factor: 1 },
  tablespoons: { unit: 'el', factor: 1 },
  tl: { unit: 'tl', factor: 1 },
  teel: { unit: 'tl', factor: 1 },
  teelöffel: { unit: 'tl', factor: 1 },
  tsp: { unit: 'tl', factor: 1 },
  teaspoon: { unit: 'tl', factor: 1 },
  teaspoons: { unit: 'tl', factor: 1 },
  prise: { unit: 'prise', factor: 1 },
  prisen: { unit: 'prise', factor: 1 },
  msp: { unit: 'prise', factor: 1 },
  messerspitze: { unit: 'prise', factor: 1 },
  pinch: { unit: 'prise', factor: 1 },
  stk: { unit: 'stk', factor: 1 },
  stück: { unit: 'stk', factor: 1 },
  stücke: { unit: 'stk', factor: 1 },
  st: { unit: 'stk', factor: 1 },
  piece: { unit: 'stk', factor: 1 },
  pieces: { unit: 'stk', factor: 1 },
  kopf: { unit: 'stk', factor: 1 },
  knolle: { unit: 'stk', factor: 1 },
  stange: { unit: 'stk', factor: 1 },
  stangen: { unit: 'stk', factor: 1 },
  bund: { unit: 'bund', factor: 1 },
  bd: { unit: 'bund', factor: 1 },
  bunch: { unit: 'bund', factor: 1 },
  handvoll: { unit: 'bund', factor: 0.5 },
  dose: { unit: 'dose', factor: 1 },
  dosen: { unit: 'dose', factor: 1 },
  can: { unit: 'dose', factor: 1 },
  cans: { unit: 'dose', factor: 1 },
  zehe: { unit: 'zehe', factor: 1 },
  zehen: { unit: 'zehe', factor: 1 },
  clove: { unit: 'zehe', factor: 1 },
  cloves: { unit: 'zehe', factor: 1 },
  knoblauchzehe: { unit: 'zehe', factor: 1 },
  knoblauchzehen: { unit: 'zehe', factor: 1 },
  scheibe: { unit: 'scheibe', factor: 1 },
  scheiben: { unit: 'scheibe', factor: 1 },
  slice: { unit: 'scheibe', factor: 1 },
  slices: { unit: 'scheibe', factor: 1 },
  pck: { unit: 'pck', factor: 1 },
  pkg: { unit: 'pck', factor: 1 },
  päckchen: { unit: 'pck', factor: 1 },
  packung: { unit: 'pck', factor: 1 },
  packungen: { unit: 'pck', factor: 1 },
  pack: { unit: 'pck', factor: 1 },
  beutel: { unit: 'pck', factor: 1 },
  becher: { unit: 'becher', factor: 1 },
};

/** Resolves a free-text unit ("EL", "kg", "Dosen") to a canonical unit and factor. */
export function parseUnit(raw: string | null | undefined): { unit: UnitKey; factor: number } | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/\.$/, '');
  return UNIT_ALIASES[key] ?? null;
}

const UNIT_LABELS: Record<string, [string, string]> = {
  g: ['g', 'g'],
  ml: ['ml', 'ml'],
  stk: ['Stück', 'Stück'],
  el: ['EL', 'EL'],
  tl: ['TL', 'TL'],
  prise: ['Prise', 'Prisen'],
  bund: ['Bund', 'Bund'],
  dose: ['Dose', 'Dosen'],
  zehe: ['Zehe', 'Zehen'],
  scheibe: ['Scheibe', 'Scheiben'],
  pck: ['Packung', 'Packungen'],
  becher: ['Becher', 'Becher'],
};

const decimal = (n: number) => {
  const rounded = Math.round(n * 100) / 100;
  return rounded.toLocaleString('de-DE', { maximumFractionDigits: rounded < 10 ? 1 : 0 });
};

/** Kitchen-style number: ½, 1 ¼ … for countable things, decimals otherwise. */
export function formatNumber(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  const frac = rounded - Math.floor(rounded);
  const whole = Math.floor(rounded);
  const fractions: [number, string][] = [
    [0.25, '¼'],
    [0.5, '½'],
    [0.75, '¾'],
  ];
  for (const [value, symbol] of fractions) {
    if (Math.abs(frac - value) < 0.02 && whole < 10) return whole === 0 ? symbol : `${whole} ${symbol}`;
  }
  return decimal(rounded);
}

/** "500 g", "1,5 kg", "2 Dosen", "½ Bund", "" (no quantity). */
export function formatAmount(qty: number | null, unit: string | null): string {
  if (qty === null || qty <= 0) return '';
  if (unit === 'g') return qty >= 1000 ? `${decimal(qty / 1000)} kg` : `${decimal(qty)} g`;
  if (unit === 'ml') return qty >= 1000 ? `${decimal(qty / 1000)} l` : `${decimal(qty)} ml`;
  const labels = unit ? UNIT_LABELS[unit] : null;
  const label = labels ? (qty > 1 ? labels[1] : labels[0]) : (unit ?? '');
  return `${formatNumber(qty)}${label ? ` ${label}` : ''}`;
}

/** Rounds a base quantity up to an amount that is sensible to buy. */
export function roundShoppingQty(qty: number, unit: BaseUnit): number {
  if (qty <= 0) return 0;
  if (unit === 'stk') return Math.ceil(qty - 0.05);
  const step = qty <= 100 ? 10 : qty <= 500 ? 25 : qty <= 2000 ? 50 : 100;
  return Math.ceil((qty - 0.001) / step) * step;
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}
