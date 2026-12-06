import type { FitnessMealKey } from '../shared/domain';

/** A natural portion of a food, so amounts read like "½ Becher" instead of "225 g". */
export interface FoodUnit {
  one: string;
  many: string;
  grams: number;
  /** Smallest sensible part of one unit, e.g. 0.5 for half a tub. */
  step: number;
}

/**
 * Foods the fitness plan builds its suggestions from. `id` is the id in the ingredient
 * catalog: nutrition, diet tags, price and shopping category come from there.
 */
export interface FitnessFood {
  id: string;
  /** Short German name as used in a suggestion ("Whey" rather than "Whey-Proteinpulver"). */
  label: string;
  unit?: FoodUnit;
  /** The unit already names the food ("3 Eier"). */
  self?: boolean;
  /** Measured in millilitres. */
  liquid?: boolean;
  /** Rounding step in grams for foods without a unit. */
  step?: number;
}

const unit = (one: string, many: string, grams: number, step: number): FoodUnit => ({ one, many, grams, step });

export const FITNESS_FOODS: readonly FitnessFood[] = [
  { id: 'skyr', label: 'Skyr', unit: unit('Becher', 'Becher', 450, 0.5) },
  { id: 'quark', label: 'Magerquark', unit: unit('Becher', 'Becher', 500, 0.5) },
  { id: 'huettenkaese', label: 'Hüttenkäse', unit: unit('Becher', 'Becher', 200, 0.5) },
  { id: 'griechischer_joghurt', label: 'griechischer Joghurt', step: 50 },
  { id: 'sojajoghurt', label: 'Sojajoghurt', unit: unit('Becher', 'Becher', 500, 0.5) },
  { id: 'proteinpulver_whey', label: 'Whey', unit: unit('Messlöffel', 'Messlöffel', 30, 0.5) },
  { id: 'proteinpulver_vegan', label: 'veganes Proteinpulver', unit: unit('Messlöffel', 'Messlöffel', 30, 0.5) },
  { id: 'eier', label: 'Eier', unit: unit('Ei', 'Eier', 60, 1), self: true },
  { id: 'vollkornbrot', label: 'Vollkornbrot', unit: unit('Scheibe', 'Scheiben', 50, 1) },
  { id: 'haferflocken', label: 'Haferflocken', step: 10 },
  { id: 'beeren_tk', label: 'Beeren', step: 50 },
  { id: 'banane', label: 'Banane', unit: unit('Banane', 'Bananen', 120, 0.5), self: true },
  { id: 'mandeln', label: 'Mandeln', step: 10 },
  { id: 'walnuesse', label: 'Walnüsse', step: 10 },
  { id: 'thunfisch_dose', label: 'Thunfisch', unit: unit('Dose', 'Dosen', 130, 0.5) },
  { id: 'kichererbsen', label: 'Kichererbsen', unit: unit('Dose', 'Dosen', 240, 0.5) },
  { id: 'raeucherlachs', label: 'Räucherlachs', step: 25 },
  { id: 'schinken_gekocht', label: 'Kochschinken', step: 25 },
  { id: 'putenbrust_aufschnitt', label: 'Putenbrust-Aufschnitt', step: 20 },
  { id: 'tofu', label: 'Tofu', unit: unit('Block', 'Blöcke', 200, 0.5) },
  { id: 'edamame', label: 'Edamame', step: 50 },
  { id: 'gurke', label: 'Gurke', unit: unit('Gurke', 'Gurken', 400, 0.5), self: true },
  { id: 'kirschtomaten', label: 'Kirschtomaten', step: 50 },
  { id: 'avocado', label: 'Avocado', unit: unit('Avocado', 'Avocados', 180, 0.5), self: true },
  { id: 'feta', label: 'Feta', step: 25 },
  { id: 'milch', label: 'Milch', liquid: true, step: 50 },
  { id: 'haferdrink', label: 'Haferdrink', liquid: true, step: 50 },
];

export interface IdeaPart {
  food: string;
  /** Amount of the basic version in grams (millilitres for liquids). */
  grams: number;
  /** Grows or shrinks with the protein the meal has to deliver. */
  scale?: boolean;
  /** Most of it that still is a normal portion; default is twice the basic amount. */
  max?: number;
}

/** A small meal that needs no recipe: put together in minutes from a few foods. */
export interface FitnessIdea {
  key: string;
  title: string;
  slots: FitnessMealKey[];
  parts: IdeaPart[];
  prep: string;
  /** Ideas of the same family are not suggested twice on one day. */
  family: string;
  /** Suited to close a protein gap on top of the regular meals. */
  booster?: boolean;
  /** Plant-based stand-in for a dairy or egg dish; offered first only to people who need it. */
  plant?: boolean;
}

export const FITNESS_IDEAS: readonly FitnessIdea[] = [
  // ---- breakfast
  {
    key: 'skyr_whey_beeren',
    title: 'Skyr mit Whey und Beeren',
    slots: ['breakfast'],
    family: 'skyr',
    parts: [{ food: 'skyr', grams: 225, scale: true }, { food: 'proteinpulver_whey', grams: 30 }, { food: 'beeren_tk', grams: 100 }],
    prep: 'Whey in den Skyr rühren, Beeren darüber.',
  },
  {
    key: 'quark_banane_hafer',
    title: 'Magerquark mit Banane und Haferflocken',
    slots: ['breakfast'],
    family: 'quark',
    parts: [{ food: 'quark', grams: 250, scale: true }, { food: 'banane', grams: 120 }, { food: 'haferflocken', grams: 30 }],
    prep: 'Quark mit einem Schuss Wasser cremig rühren, Banane in Scheiben und Haferflocken dazu.',
  },
  {
    key: 'protein_porridge',
    title: 'Protein-Porridge mit Beeren',
    slots: ['breakfast'],
    family: 'whey',
    parts: [{ food: 'haferflocken', grams: 50 }, { food: 'milch', grams: 250 }, { food: 'proteinpulver_whey', grams: 30, scale: true }, { food: 'beeren_tk', grams: 100 }],
    prep: 'Haferflocken in der Milch kurz aufkochen, vom Herd nehmen, Whey einrühren, Beeren dazu.',
  },
  {
    key: 'ruehrei_brot',
    title: 'Rührei mit Vollkornbrot',
    slots: ['breakfast', 'dinner'],
    family: 'egg',
    parts: [{ food: 'eier', grams: 180, scale: true, max: 240 }, { food: 'vollkornbrot', grams: 50 }, { food: 'kirschtomaten', grams: 100 }],
    prep: 'Eier verquirlen und bei mittlerer Hitze stocken lassen, dazu Brot und Tomaten.',
  },
  {
    key: 'huettenkaese_schinken_brot',
    title: 'Vollkornbrot mit Hüttenkäse und Kochschinken',
    slots: ['breakfast', 'dinner'],
    family: 'cottage',
    parts: [{ food: 'vollkornbrot', grams: 100 }, { food: 'huettenkaese', grams: 200, scale: true, max: 300 }, { food: 'schinken_gekocht', grams: 50 }],
    prep: 'Brote mit Hüttenkäse bestreichen und mit Schinken belegen.',
  },
  {
    key: 'lachs_ei_brot',
    title: 'Vollkornbrot mit Räucherlachs und Ei',
    slots: ['breakfast', 'lunch', 'dinner'],
    family: 'salmon',
    parts: [{ food: 'vollkornbrot', grams: 100 }, { food: 'raeucherlachs', grams: 75, scale: true, max: 125 }, { food: 'eier', grams: 60 }, { food: 'gurke', grams: 200 }],
    prep: 'Ei hart kochen, Brote mit Lachs, Ei und Gurkenscheiben belegen.',
  },
  {
    key: 'soja_protein_bowl',
    title: 'Sojajoghurt mit Proteinpulver und Beeren',
    slots: ['breakfast'],
    plant: true,
    family: 'soy-yoghurt',
    parts: [{ food: 'sojajoghurt', grams: 250, scale: true }, { food: 'proteinpulver_vegan', grams: 30 }, { food: 'beeren_tk', grams: 100 }, { food: 'haferflocken', grams: 30 }],
    prep: 'Proteinpulver in den Joghurt rühren, Beeren und Haferflocken darüber.',
  },
  {
    key: 'tofu_ruehrei',
    title: 'Tofu-Rührei mit Vollkornbrot',
    slots: ['breakfast', 'dinner'],
    plant: true,
    family: 'tofu',
    parts: [{ food: 'tofu', grams: 200, scale: true, max: 300 }, { food: 'vollkornbrot', grams: 50 }, { food: 'kirschtomaten', grams: 100 }],
    prep: 'Tofu zerbröseln, mit Kurkuma und Salz anbraten, Tomaten kurz mitbraten.',
  },
  {
    key: 'joghurt_walnuss',
    title: 'Griechischer Joghurt mit Walnüssen und Beeren',
    slots: ['breakfast'],
    family: 'yoghurt',
    parts: [{ food: 'griechischer_joghurt', grams: 250, scale: true }, { food: 'walnuesse', grams: 20 }, { food: 'beeren_tk', grams: 100 }],
    prep: 'Joghurt in eine Schale geben, Walnüsse und Beeren darüber.',
  },

  // ---- snack
  {
    key: 'whey_shake_wasser',
    title: 'Whey-Shake mit Wasser',
    slots: ['snack'],
    family: 'whey',
    booster: true,
    parts: [{ food: 'proteinpulver_whey', grams: 30, scale: true }],
    prep: 'Mit 300 ml kaltem Wasser schütteln.',
  },
  {
    key: 'whey_shake_milch',
    title: 'Whey-Shake mit Milch',
    slots: ['snack'],
    family: 'whey',
    booster: true,
    parts: [{ food: 'proteinpulver_whey', grams: 30, scale: true }, { food: 'milch', grams: 250 }],
    prep: 'Whey mit der Milch schütteln.',
  },
  {
    key: 'skyr_beeren',
    title: 'Skyr mit Beeren',
    slots: ['snack'],
    family: 'skyr',
    booster: true,
    parts: [{ food: 'skyr', grams: 225, scale: true }, { food: 'beeren_tk', grams: 100 }],
    prep: 'Beeren über den Skyr geben.',
  },
  {
    key: 'quark_beeren',
    title: 'Magerquark mit Beeren',
    slots: ['snack'],
    family: 'quark',
    booster: true,
    parts: [{ food: 'quark', grams: 250, scale: true }, { food: 'beeren_tk', grams: 100 }],
    prep: 'Quark mit einem Schuss Wasser cremig rühren, Beeren dazu.',
  },
  {
    key: 'gekochte_eier',
    title: 'Hart gekochte Eier',
    slots: ['snack'],
    family: 'egg',
    booster: true,
    parts: [{ food: 'eier', grams: 120, scale: true, max: 180 }],
    prep: 'Lassen sich gut für drei Tage vorkochen.',
  },
  {
    key: 'huettenkaese_gurke',
    title: 'Hüttenkäse mit Gurke',
    slots: ['snack'],
    family: 'cottage',
    booster: true,
    parts: [{ food: 'huettenkaese', grams: 200, scale: true, max: 300 }, { food: 'gurke', grams: 200 }],
    prep: 'Gurke würfeln, mit Hüttenkäse, Salz und Pfeffer mischen.',
  },
  {
    key: 'thunfisch_brot',
    title: 'Vollkornbrot mit Thunfisch',
    slots: ['snack'],
    family: 'tuna',
    parts: [{ food: 'vollkornbrot', grams: 50 }, { food: 'thunfisch_dose', grams: 65, scale: true }],
    prep: 'Thunfisch abtropfen lassen und aufs Brot geben.',
  },
  {
    key: 'veganer_shake',
    title: 'Veganer Protein-Shake',
    slots: ['snack'],
    plant: true,
    family: 'vegan-protein',
    booster: true,
    parts: [{ food: 'proteinpulver_vegan', grams: 30, scale: true }, { food: 'haferdrink', grams: 250 }],
    prep: 'Mit dem Haferdrink schütteln.',
  },
  {
    key: 'edamame',
    title: 'Edamame mit Meersalz',
    slots: ['snack'],
    family: 'edamame',
    booster: true,
    parts: [{ food: 'edamame', grams: 150, scale: true, max: 250 }],
    prep: 'Gefroren fünf Minuten in Salzwasser kochen.',
  },
  {
    key: 'mandeln',
    title: 'Eine Handvoll Mandeln',
    slots: ['snack'],
    family: 'nuts',
    parts: [{ food: 'mandeln', grams: 30 }],
    prep: 'Gut für unterwegs.',
  },

  // ---- lunch and dinner without cooking much
  {
    key: 'thunfisch_kichererbsen_salat',
    title: 'Thunfischsalat mit Kichererbsen',
    slots: ['lunch', 'dinner'],
    family: 'tuna',
    parts: [{ food: 'thunfisch_dose', grams: 130, scale: true, max: 195 }, { food: 'kichererbsen', grams: 120 }, { food: 'gurke', grams: 200 }, { food: 'kirschtomaten', grams: 150 }],
    prep: 'Alles würfeln und mit Zitronensaft, Olivenöl, Salz und Pfeffer mischen.',
  },
  {
    key: 'brot_pute_huettenkaese',
    title: 'Vollkornbrote mit Putenbrust und Hüttenkäse',
    slots: ['lunch', 'dinner'],
    family: 'cottage',
    parts: [{ food: 'vollkornbrot', grams: 150 }, { food: 'putenbrust_aufschnitt', grams: 80, scale: true }, { food: 'huettenkaese', grams: 100, scale: true }, { food: 'gurke', grams: 200 }],
    prep: 'Brote mit Hüttenkäse bestreichen, mit Putenbrust und Gurke belegen.',
  },
  {
    key: 'eier_avocado_brot',
    title: 'Vollkornbrot mit Ei und Avocado',
    slots: ['lunch', 'dinner'],
    family: 'egg',
    parts: [{ food: 'vollkornbrot', grams: 100 }, { food: 'eier', grams: 180, scale: true, max: 240 }, { food: 'avocado', grams: 90 }],
    prep: 'Eier kochen, Avocado zerdrücken und aufs Brot streichen, Eier in Scheiben darauf.',
  },
  {
    key: 'kichererbsen_feta_salat',
    title: 'Kichererbsensalat mit Feta',
    slots: ['lunch', 'dinner'],
    family: 'chickpea',
    parts: [{ food: 'kichererbsen', grams: 240 }, { food: 'feta', grams: 75, scale: true }, { food: 'gurke', grams: 200 }, { food: 'kirschtomaten', grams: 150 }],
    prep: 'Kichererbsen abspülen, mit gewürfeltem Gemüse und Feta mischen, mit Zitrone und Öl anmachen.',
  },
  {
    key: 'tofu_edamame_bowl',
    title: 'Tofu-Edamame-Bowl',
    slots: ['lunch', 'dinner'],
    plant: true,
    family: 'tofu',
    parts: [{ food: 'tofu', grams: 200, scale: true, max: 300 }, { food: 'edamame', grams: 100 }, { food: 'kichererbsen', grams: 120 }, { food: 'gurke', grams: 200 }],
    prep: 'Tofu würfeln und anbraten, Edamame kochen, alles mit Sojasauce anrichten.',
  },
  {
    key: 'skyr_bowl_gross',
    title: 'Große Skyr-Bowl mit Haferflocken und Banane',
    slots: ['lunch'],
    family: 'skyr',
    parts: [{ food: 'skyr', grams: 450, scale: true }, { food: 'haferflocken', grams: 40 }, { food: 'banane', grams: 120 }, { food: 'mandeln', grams: 10 }],
    prep: 'Skyr in eine Schale geben, Haferflocken, Banane und gehackte Mandeln darüber.',
  },
];
