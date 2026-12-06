import type { CatalogIngredient } from '../src/shared/catalog';
import type { BaseUnit, CategoryKey, IngredientRole, IngredientTag } from '../src/shared/domain';

/**
 * Global ingredient master data (seed for `ingredients_catalog`).
 *
 * Conventions:
 * - Nutrition is per 100 g raw/uncooked, or per 100 ml when `defaultUnit` is `ml`.
 * - `gramsPerPiece` is the weight of one natural piece (one onion, one egg, one slice,
 *   one bunch of herbs, one can drained, one tub/block for chilled packs).
 * - Cans are counted in `stk`; coconut milk is the exception (liquid → `ml`, one can = 400).
 * - Tortilla wraps: one `stk` is one wrap, a pack holds 6.
 * - Stocks are stored as prepared broth in `ml`; the package is the yield of one jar of
 *   instant stock.
 * - Prices are approximate German mid-range retail prices (2025) in euro cents.
 */

type Nutrition = [kcal: number, protein: number, carbs: number, fat: number];
type Pack = [size: number, unit: BaseUnit, priceCents: number];

interface Opts {
  role: IngredientRole;
  syn?: string[];
  /** Bring! article name, defaults to `name`. */
  bring?: string;
  gpp?: number | null;
  tags?: IngredientTag[];
  pantry?: boolean;
  season?: number[];
}

const i = (
  id: string,
  name: string,
  category: CategoryKey,
  defaultUnit: BaseUnit,
  [kcal100, protein100, carbs100, fat100]: Nutrition,
  [packageSize, packageUnit, priceCents]: Pack,
  o: Opts,
): CatalogIngredient => ({
  id,
  name,
  synonyms: o.syn ?? [],
  category,
  defaultUnit,
  bringName: o.bring ?? name,
  kcal100,
  protein100,
  carbs100,
  fat100,
  gramsPerPiece: o.gpp ?? null,
  tags: o.tags ?? [],
  role: o.role,
  pantryDefault: o.pantry ?? false,
  packageSize,
  packageUnit,
  priceCents,
  seasonMonths: o.season ?? [],
});

export const CATALOG: CatalogIngredient[] = [
  // ───────────────────────────── Gemüse ─────────────────────────────
  i('zwiebel', 'Zwiebeln', 'produce', 'g', [30, 1.2, 4.9, 0.3], [1000, 'g', 149], { role: 'vegetable', syn: ['zwiebel', 'speisezwiebel', 'speisezwiebeln', 'gemüsezwiebel', 'gemüsezwiebeln', 'gelbe zwiebel', 'gelbe zwiebeln', 'onion', 'onions'], gpp: 100, tags: ['high_fodmap'] }),
  i('rote_zwiebel', 'Rote Zwiebeln', 'produce', 'g', [33, 1.2, 5.6, 0.2], [500, 'g', 129], { role: 'vegetable', syn: ['rote zwiebel', 'red onion', 'red onions'], bring: 'Zwiebeln', gpp: 100, tags: ['high_fodmap'] }),
  i('schalotten', 'Schalotten', 'produce', 'g', [72, 2.5, 13.8, 0.1], [250, 'g', 149], { role: 'vegetable', syn: ['schalotte', 'shallot', 'shallots'], gpp: 30, tags: ['high_fodmap'] }),
  i('fruehlingszwiebeln', 'Frühlingszwiebeln', 'produce', 'g', [32, 1.8, 4.4, 0.2], [150, 'g', 79], { role: 'vegetable', syn: ['frühlingszwiebel', 'lauchzwiebel', 'lauchzwiebeln', 'fruehlingszwiebel', 'spring onion', 'spring onions', 'scallions', 'green onions'], gpp: 20, tags: ['high_fodmap'], season: [5, 6, 7, 8, 9, 10] }),
  i('knoblauch', 'Knoblauch', 'produce', 'stk', [149, 6.4, 28.4, 0.5], [1, 'stk', 59], { role: 'spice', syn: ['knoblauchzehe', 'knoblauchzehen', 'knoblauchknolle', 'frischer knoblauch', 'garlic', 'garlic clove', 'garlic cloves'], gpp: 50, tags: ['high_fodmap', 'anti_inflammatory'] }),
  i('karotten', 'Karotten', 'produce', 'g', [39, 0.9, 6.8, 0.2], [1000, 'g', 129], { role: 'vegetable', syn: ['karotte', 'möhre', 'möhren', 'mohrrübe', 'mohrrüben', 'gelbe rüben', 'carrot', 'carrots'], gpp: 80 }),
  i('kartoffeln', 'Kartoffeln', 'produce', 'g', [73, 2.0, 15.6, 0.1], [2000, 'g', 279], { role: 'carb', syn: ['kartoffel', 'speisekartoffeln', 'festkochende kartoffeln', 'mehligkochende kartoffeln', 'vorwiegend festkochende kartoffeln', 'pellkartoffeln', 'drillinge', 'potato', 'potatoes'], gpp: 120 }),
  i('suesskartoffeln', 'Süßkartoffeln', 'produce', 'g', [86, 1.6, 17.1, 0.1], [1000, 'g', 249], { role: 'carb', syn: ['süßkartoffel', 'suesskartoffel', 'süsskartoffel', 'süsskartoffeln', 'batate', 'sweet potato', 'sweet potatoes'], gpp: 300 }),
  i('tomaten', 'Tomaten', 'produce', 'g', [18, 0.9, 2.6, 0.2], [500, 'g', 199], { role: 'vegetable', syn: ['tomate', 'strauchtomaten', 'strauchtomate', 'rispentomaten', 'fleischtomaten', 'romatomaten', 'tomato', 'tomatoes'], gpp: 120, season: [7, 8, 9, 10] }),
  i('kirschtomaten', 'Kirschtomaten', 'produce', 'g', [20, 1.0, 3.0, 0.3], [250, 'g', 149], { role: 'vegetable', syn: ['kirschtomate', 'cherrytomaten', 'cherrytomate', 'cherry-tomaten', 'cocktailtomaten', 'cocktailtomate', 'datteltomaten', 'cherry tomatoes'], bring: 'Cherrytomaten', gpp: 15, season: [7, 8, 9, 10] }),
  i('gurke', 'Gurke', 'produce', 'stk', [14, 0.6, 1.8, 0.2], [1, 'stk', 79], { role: 'vegetable', syn: ['salatgurke', 'salatgurken', 'gurken', 'schlangengurke', 'minigurken', 'cucumber', 'cucumbers'], gpp: 400, season: [6, 7, 8, 9] }),
  i('paprika', 'Paprika', 'produce', 'stk', [30, 1.0, 5.0, 0.3], [3, 'stk', 229], { role: 'vegetable', syn: ['paprikaschote', 'paprikaschoten', 'rote paprika', 'gelbe paprika', 'grüne paprika', 'orange paprika', 'gemüsepaprika', 'spitzpaprika', 'bell pepper', 'bell peppers', 'red pepper'], gpp: 180, season: [7, 8, 9, 10] }),
  i('zucchini', 'Zucchini', 'produce', 'g', [19, 1.6, 2.2, 0.4], [500, 'g', 149], { role: 'vegetable', syn: ['zucchino', 'zucchinis', 'zuchini', 'courgette', 'courgettes'], gpp: 250, season: [6, 7, 8, 9, 10] }),
  i('aubergine', 'Aubergine', 'produce', 'stk', [21, 1.2, 2.6, 0.2], [1, 'stk', 129], { role: 'vegetable', syn: ['auberginen', 'eggplant', 'melanzani'], gpp: 300, season: [7, 8, 9, 10] }),
  i('brokkoli', 'Brokkoli', 'produce', 'g', [34, 3.8, 2.7, 0.2], [500, 'g', 149], { role: 'vegetable', syn: ['broccoli', 'brokkoliröschen', 'broccoliröschen', 'brokoli'], gpp: 500, season: [6, 7, 8, 9, 10, 11] }),
  i('blumenkohl', 'Blumenkohl', 'produce', 'g', [25, 2.5, 2.3, 0.3], [800, 'g', 199], { role: 'vegetable', syn: ['karfiol', 'blumenkohlröschen', 'cauliflower'], gpp: 800, tags: ['high_fodmap'], season: [6, 7, 8, 9, 10] }),
  i('spinat', 'Spinat', 'produce', 'g', [22, 2.8, 0.6, 0.3], [200, 'g', 179], { role: 'vegetable', syn: ['blattspinat', 'babyspinat', 'baby-spinat', 'frischer spinat', 'junger spinat', 'spinach', 'baby spinach'], gpp: 200, tags: ['anti_inflammatory'], season: [3, 4, 5, 9, 10, 11] }),
  i('champignons', 'Champignons', 'produce', 'g', [22, 3.1, 2.3, 0.3], [400, 'g', 199], { role: 'vegetable', syn: ['champignon', 'pilze', 'pilz', 'braune champignons', 'weiße champignons', 'egerlinge', 'steinchampignons', 'mushrooms', 'mushroom', 'button mushrooms'], gpp: 20, tags: ['high_fodmap'] }),
  i('lauch', 'Lauch', 'produce', 'stk', [29, 2.2, 3.3, 0.3], [1, 'stk', 99], { role: 'vegetable', syn: ['porree', 'lauchstange', 'lauchstangen', 'leek', 'leeks'], gpp: 200, tags: ['high_fodmap'], season: [8, 9, 10, 11, 12, 1, 2, 3] }),
  i('sellerie', 'Knollensellerie', 'produce', 'g', [27, 1.6, 2.3, 0.3], [800, 'g', 199], { role: 'vegetable', syn: ['sellerie', 'sellerieknolle', 'knollen-sellerie', 'celeriac', 'celery root'], bring: 'Sellerie', gpp: 800, season: [9, 10, 11, 12, 1, 2] }),
  i('staudensellerie', 'Staudensellerie', 'produce', 'g', [16, 0.9, 1.8, 0.2], [400, 'g', 149], { role: 'vegetable', syn: ['stangensellerie', 'selleriestange', 'selleriestangen', 'bleichsellerie', 'celery', 'celery stalks'], bring: 'Sellerie', gpp: 40, tags: ['high_fodmap'], season: [6, 7, 8, 9, 10] }),
  i('rote_bete', 'Rote Bete', 'produce', 'g', [43, 1.5, 8.4, 0.1], [500, 'g', 149], { role: 'vegetable', syn: ['rote beete', 'rote rüben', 'rote rübe', 'rote bete vorgekocht', 'gekochte rote bete', 'randen', 'beetroot', 'beets'], gpp: 150, tags: ['high_fodmap'], season: [9, 10, 11, 12, 1, 2, 3] }),
  i('kuerbis_hokkaido', 'Hokkaido-Kürbis', 'produce', 'g', [63, 1.7, 12.6, 0.6], [1000, 'g', 249], { role: 'vegetable', syn: ['hokkaido', 'hokkaidokürbis', 'hokkaido kürbis', 'kürbis', 'speisekürbis', 'pumpkin', 'hokkaido pumpkin'], bring: 'Kürbis', gpp: 1000, season: [9, 10, 11] }),
  i('gruene_bohnen', 'Grüne Bohnen', 'produce', 'g', [33, 2.4, 5.1, 0.2], [500, 'g', 249], { role: 'vegetable', syn: ['grüne bohne', 'buschbohnen', 'brechbohnen', 'stangenbohnen', 'prinzessbohnen', 'gruene bohnen', 'fisolen', 'green beans'], bring: 'Bohnen', season: [6, 7, 8, 9, 10] }),
  i('weisskohl', 'Weißkohl', 'produce', 'g', [25, 1.4, 4.2, 0.2], [1000, 'g', 129], { role: 'vegetable', syn: ['weisskohl', 'weißkraut', 'weisskraut', 'kraut', 'kohl', 'white cabbage', 'cabbage'], bring: 'Kohl', gpp: 1500, season: [9, 10, 11, 12, 1, 2] }),
  i('rotkohl', 'Rotkohl', 'produce', 'g', [27, 1.5, 3.5, 0.2], [1000, 'g', 149], { role: 'vegetable', syn: ['rotkraut', 'blaukraut', 'red cabbage'], bring: 'Kohl', gpp: 1200, season: [9, 10, 11, 12, 1, 2] }),
  i('wirsing', 'Wirsing', 'produce', 'g', [31, 3.0, 2.9, 0.4], [1000, 'g', 199], { role: 'vegetable', syn: ['wirsingkohl', 'savoy cabbage'], bring: 'Kohl', gpp: 1000, tags: ['high_fodmap'], season: [9, 10, 11, 12, 1, 2] }),
  i('rosenkohl', 'Rosenkohl', 'produce', 'g', [36, 4.5, 3.3, 0.3], [500, 'g', 199], { role: 'vegetable', syn: ['kohlsprossen', 'brussels sprouts'], gpp: 15, tags: ['high_fodmap'], season: [10, 11, 12, 1, 2] }),
  i('gruenkohl', 'Grünkohl', 'produce', 'g', [37, 4.3, 2.5, 0.9], [500, 'g', 199], { role: 'vegetable', syn: ['gruenkohl', 'federkohl', 'braunkohl', 'kale'], tags: ['anti_inflammatory'], season: [11, 12, 1, 2] }),
  i('kohlrabi', 'Kohlrabi', 'produce', 'stk', [24, 1.9, 3.7, 0.1], [1, 'stk', 99], { role: 'vegetable', syn: ['kohlrabis', 'kohlrabiknolle'], gpp: 300, season: [5, 6, 7, 8, 9, 10] }),
  i('spargel', 'Spargel', 'produce', 'g', [18, 1.9, 2.0, 0.1], [500, 'g', 499], { role: 'vegetable', syn: ['weißer spargel', 'weisser spargel', 'grüner spargel', 'spargelstangen', 'asparagus', 'green asparagus'], gpp: 50, tags: ['high_fodmap'], season: [4, 5, 6] }),
  i('fenchel', 'Fenchel', 'produce', 'stk', [25, 1.4, 3.0, 0.3], [1, 'stk', 129], { role: 'vegetable', syn: ['fenchelknolle', 'fenchelknollen', 'fennel'], gpp: 300, season: [6, 7, 8, 9, 10] }),
  i('eisbergsalat', 'Eisbergsalat', 'produce', 'stk', [14, 0.9, 1.9, 0.1], [1, 'stk', 129], { role: 'vegetable', syn: ['eisberg', 'eissalat', 'iceberg lettuce'], bring: 'Salat', gpp: 500, season: [5, 6, 7, 8, 9, 10] }),
  i('kopfsalat', 'Kopfsalat', 'produce', 'stk', [13, 1.3, 1.1, 0.2], [1, 'stk', 119], { role: 'vegetable', syn: ['salat', 'salatkopf', 'blattsalat', 'grüner salat', 'romanasalat', 'salatherzen', 'lettuce', 'romaine lettuce'], bring: 'Salat', gpp: 300, season: [5, 6, 7, 8, 9, 10] }),
  i('rucola', 'Rucola', 'produce', 'g', [25, 2.6, 2.1, 0.7], [125, 'g', 129], { role: 'vegetable', syn: ['rukola', 'rauke', 'arugula', 'rocket'], gpp: 125, tags: ['anti_inflammatory'], season: [5, 6, 7, 8, 9] }),
  i('feldsalat', 'Feldsalat', 'produce', 'g', [14, 1.8, 0.7, 0.4], [150, 'g', 149], { role: 'vegetable', syn: ['rapunzel', 'ackersalat', 'nüsslisalat', 'vogerlsalat', "lamb's lettuce"], bring: 'Salat', gpp: 150, tags: ['anti_inflammatory'], season: [10, 11, 12, 1, 2, 3] }),
  i('radieschen', 'Radieschen', 'produce', 'stk', [15, 1.0, 2.1, 0.1], [1, 'stk', 79], { role: 'vegetable', syn: ['radies', 'radish', 'radishes'], gpp: 150, season: [4, 5, 6, 7, 8, 9] }),
  i('suppengruen', 'Suppengrün', 'produce', 'stk', [30, 1.5, 4.5, 0.3], [1, 'stk', 149], { role: 'vegetable', syn: ['suppengemüse', 'suppenbund', 'suppengruen'], gpp: 500, tags: ['high_fodmap'] }),
  i('ingwer', 'Ingwer', 'produce', 'g', [80, 1.8, 15.8, 0.8], [100, 'g', 69], { role: 'spice', syn: ['ingwerwurzel', 'frischer ingwer', 'ingwerknolle', 'ginger', 'fresh ginger'], gpp: 20, tags: ['anti_inflammatory'] }),
  i('chili', 'Chili', 'produce', 'stk', [40, 1.9, 7.3, 0.4], [3, 'stk', 99], { role: 'spice', syn: ['chilischote', 'chilischoten', 'rote chili', 'rote chilischote', 'grüne chili', 'peperoni', 'chilli', 'red chili', 'chili pepper', 'jalapeño', 'jalapeno'], gpp: 15, tags: ['spicy'] }),
  i('avocado', 'Avocado', 'produce', 'stk', [160, 2.0, 1.8, 14.7], [1, 'stk', 129], { role: 'vegetable', syn: ['avocados', 'hass avocado', 'avokado'], gpp: 180, tags: ['high_fodmap'] }),

  // ───────────────────────────── Obst ─────────────────────────────
  i('zitrone', 'Zitrone', 'produce', 'stk', [36, 0.8, 3.2, 0.6], [1, 'stk', 49], { role: 'fruit', syn: ['zitronen', 'bio-zitrone', 'bio zitrone', 'zitronensaft', 'zitronenschale', 'zitronenabrieb', 'lemon', 'lemons', 'lemon juice', 'lemon zest'], gpp: 100 }),
  i('limette', 'Limette', 'produce', 'stk', [30, 0.7, 7.7, 0.2], [1, 'stk', 39], { role: 'fruit', syn: ['limetten', 'bio-limette', 'limettensaft', 'limettenschale', 'limettenabrieb', 'lime', 'limes', 'lime juice'], gpp: 70 }),
  i('orange', 'Orange', 'produce', 'stk', [47, 0.9, 9.2, 0.2], [1, 'stk', 59], { role: 'fruit', syn: ['orangen', 'apfelsine', 'apfelsinen', 'orangenschale', 'bio-orange', 'oranges'], gpp: 200 }),
  i('apfel', 'Äpfel', 'produce', 'g', [54, 0.3, 11.4, 0.2], [1000, 'g', 249], { role: 'fruit', syn: ['apfel', 'aepfel', 'apple', 'apples'], gpp: 150, tags: ['high_fodmap'], season: [8, 9, 10, 11] }),
  i('banane', 'Bananen', 'produce', 'g', [93, 1.1, 20.0, 0.3], [1000, 'g', 179], { role: 'fruit', syn: ['banane', 'banana', 'bananas'], gpp: 120 }),
  i('erdbeeren', 'Erdbeeren', 'produce', 'g', [32, 0.8, 5.5, 0.4], [500, 'g', 299], { role: 'fruit', syn: ['erdbeere', 'strawberry', 'strawberries'], gpp: 15, tags: ['anti_inflammatory'], season: [5, 6, 7] }),
  i('heidelbeeren', 'Heidelbeeren', 'produce', 'g', [57, 0.7, 12.1, 0.3], [250, 'g', 279], { role: 'fruit', syn: ['heidelbeere', 'blaubeeren', 'blaubeere', 'kulturheidelbeeren', 'blueberry', 'blueberries'], tags: ['anti_inflammatory'], season: [6, 7, 8, 9] }),
  i('himbeeren', 'Himbeeren', 'produce', 'g', [36, 1.3, 4.8, 0.3], [125, 'g', 199], { role: 'fruit', syn: ['himbeere', 'raspberry', 'raspberries'], tags: ['anti_inflammatory'], season: [6, 7, 8] }),
  i('mango', 'Mango', 'produce', 'stk', [62, 0.6, 12.8, 0.4], [1, 'stk', 149], { role: 'fruit', syn: ['mangos', 'mangofrucht'], gpp: 300, tags: ['high_fodmap'] }),

  // ───────────────────────────── Frische Kräuter (1 stk = 1 Bund/Topf) ─────────────────────────────
  i('basilikum', 'Basilikum', 'produce', 'stk', [23, 3.2, 1.1, 0.6], [1, 'stk', 149], { role: 'herb', syn: ['basilikumblätter', 'frisches basilikum', 'frischer basilikum', 'basilikum frisch', 'basil', 'fresh basil'], gpp: 30 }),
  i('petersilie', 'Petersilie', 'produce', 'stk', [36, 3.0, 3.0, 0.8], [1, 'stk', 99], { role: 'herb', syn: ['glatte petersilie', 'krause petersilie', 'blattpetersilie', 'petersilienblätter', 'frische petersilie', 'petersilie gehackt', 'parsley', 'fresh parsley'], gpp: 40 }),
  i('koriander', 'Koriander', 'produce', 'stk', [23, 2.1, 0.9, 0.5], [1, 'stk', 129], { role: 'herb', syn: ['koriandergrün', 'frischer koriander', 'korianderblätter', 'koriander frisch', 'cilantro', 'fresh coriander', 'coriander leaves'], gpp: 30 }),
  i('schnittlauch', 'Schnittlauch', 'produce', 'stk', [30, 3.3, 1.9, 0.7], [1, 'stk', 99], { role: 'herb', syn: ['schnittlauchröllchen', 'frischer schnittlauch', 'chives'], gpp: 25 }),
  i('dill', 'Dill', 'produce', 'stk', [43, 3.5, 4.9, 1.1], [1, 'stk', 129], { role: 'herb', syn: ['dillspitzen', 'frischer dill', 'dillkraut'], gpp: 30 }),
  i('minze', 'Minze', 'produce', 'stk', [44, 3.8, 5.3, 0.7], [1, 'stk', 129], { role: 'herb', syn: ['pfefferminze', 'frische minze', 'minzblätter', 'mint', 'fresh mint'], bring: 'Pfefferminze', gpp: 30 }),

  // ───────────────────────────── Fleisch & Wurst ─────────────────────────────
  i('haehnchenbrust', 'Hähnchenbrust', 'meat_fish', 'g', [110, 23.0, 0, 2.0], [400, 'g', 549], { role: 'protein', syn: ['hähnchenbrustfilet', 'hähnchenbrustfilets', 'hähnchenfilet', 'hähnchenbrüste', 'hühnerbrust', 'hühnerbrustfilet', 'hähnchen-innenfilets', 'hähnchengeschnetzeltes', 'hähnchen', 'huhn', 'chicken breast', 'chicken breasts', 'chicken'], gpp: 200, tags: ['meat', 'poultry'] }),
  i('haehnchenschenkel', 'Hähnchenschenkel', 'meat_fish', 'g', [185, 17.5, 0, 12.5], [800, 'g', 449], { role: 'protein', syn: ['hähnchenkeule', 'hähnchenkeulen', 'hähnchenunterschenkel', 'hähnchenoberschenkel', 'hühnerkeule', 'hühnerkeulen', 'chicken thighs', 'chicken legs', 'chicken drumsticks'], bring: 'Hähnchen', gpp: 250, tags: ['meat', 'poultry'] }),
  i('putenbrust', 'Putenbrust', 'meat_fish', 'g', [107, 24.0, 0, 1.0], [400, 'g', 499], { role: 'protein', syn: ['putenbrustfilet', 'putenschnitzel', 'putenfilet', 'putengeschnetzeltes', 'putenmedaillons', 'pute', 'truthahn', 'truthahnbrust', 'turkey breast', 'turkey'], gpp: 150, tags: ['meat', 'poultry'] }),
  i('hackfleisch_gemischt', 'Hackfleisch gemischt', 'meat_fish', 'g', [252, 18.0, 0, 20.0], [500, 'g', 449], { role: 'protein', syn: ['gemischtes hackfleisch', 'hackfleisch', 'hack', 'gehacktes', 'gemischtes hack', 'hackfleisch halb und halb', 'minced meat', 'ground meat', 'mince'], bring: 'Hackfleisch', tags: ['meat', 'pork', 'beef'] }),
  i('rinderhackfleisch', 'Rinderhackfleisch', 'meat_fish', 'g', [215, 20.0, 0, 15.0], [500, 'g', 549], { role: 'protein', syn: ['rinderhack', 'rindergehacktes', 'hackfleisch vom rind', 'tatar', 'ground beef', 'minced beef', 'beef mince'], bring: 'Hackfleisch', tags: ['meat', 'beef'] }),
  i('rinderhueftsteak', 'Rinderhüftsteak', 'meat_fish', 'g', [120, 22.0, 0, 3.5], [400, 'g', 899], { role: 'protein', syn: ['hüftsteak', 'hüftsteaks', 'rindersteak', 'rindersteaks', 'rumpsteak', 'rinderhüfte', 'rinderstreifen', 'rindergeschnetzeltes', 'steak', 'beef steak', 'sirloin steak', 'beef'], bring: 'Steak', gpp: 200, tags: ['meat', 'beef'] }),
  i('rindergulasch', 'Rindergulasch', 'meat_fish', 'g', [130, 21.0, 0, 5.0], [500, 'g', 749], { role: 'protein', syn: ['gulaschfleisch', 'rindergulaschfleisch', 'gulasch vom rind', 'rindfleisch', 'rinderbraten', 'suppenfleisch', 'stewing beef', 'beef stew meat'], bring: 'Rindfleisch', tags: ['meat', 'beef'] }),
  i('schweinefilet', 'Schweinefilet', 'meat_fish', 'g', [111, 22.0, 0, 2.5], [500, 'g', 599], { role: 'protein', syn: ['schweinelende', 'schweinefilets', 'schweinemedaillons', 'schweinelendchen', 'pork tenderloin', 'pork fillet'], bring: 'Schweinefleisch', gpp: 450, tags: ['meat', 'pork'] }),
  i('schweineschnitzel', 'Schweineschnitzel', 'meat_fish', 'g', [106, 22.0, 0, 2.0], [500, 'g', 499], { role: 'protein', syn: ['schnitzel', 'schweinerücken', 'schweinerückensteak', 'schweinesteak', 'schweinesteaks', 'minutensteaks', 'schweinegeschnetzeltes', 'schweinefleisch', 'pork schnitzel', 'pork loin', 'pork'], bring: 'Schnitzel', gpp: 150, tags: ['meat', 'pork'] }),
  i('speck', 'Speck', 'meat_fish', 'g', [281, 17.0, 0.5, 23.5], [250, 'g', 229], { role: 'protein', syn: ['bacon', 'speckwürfel', 'schinkenwürfel', 'schinkenspeck', 'frühstücksspeck', 'baconwürfel', 'räucherspeck', 'bauchspeck', 'durchwachsener speck', 'pancetta'], gpp: 15, tags: ['meat', 'pork'] }),
  i('schinken_gekocht', 'Kochschinken', 'meat_fish', 'g', [111, 20.0, 1.0, 3.0], [200, 'g', 249], { role: 'protein', syn: ['gekochter schinken', 'hinterkochschinken', 'schinken', 'kochschinkenwürfel', 'schinken gekocht', 'cooked ham', 'ham'], bring: 'Schinken', gpp: 25, tags: ['meat', 'pork'] }),
  i('putenbrust_aufschnitt', 'Putenbrust-Aufschnitt', 'meat_fish', 'g', [105, 21.0, 1.0, 2.0], [150, 'g', 199], { role: 'protein', syn: ['putenbrustaufschnitt', 'putenaufschnitt', 'putenbrust aufschnitt', 'geflügelaufschnitt'], bring: 'Aufschnitt', gpp: 20, tags: ['meat', 'poultry'] }),
  i('chorizo', 'Chorizo', 'meat_fish', 'g', [450, 24.0, 2.0, 38.5], [200, 'g', 299], { role: 'protein', syn: ['chorizowurst', 'chorizo wurst', 'chorizo-wurst', 'spanische paprikawurst'], gpp: 200, tags: ['meat', 'pork'] }),
  i('salami', 'Salami', 'meat_fish', 'g', [376, 21.0, 1.0, 32.0], [100, 'g', 179], { role: 'protein', syn: ['salamischeiben', 'pizzasalami', 'edelsalami'], gpp: 5, tags: ['meat', 'pork', 'beef'] }),
  i('bratwurst', 'Bratwurst', 'meat_fish', 'g', [290, 13.0, 1.0, 26.0], [400, 'g', 349], { role: 'protein', syn: ['bratwürste', 'bratwürstchen', 'rostbratwurst', 'nürnberger', 'grobe bratwurst', 'thüringer'], gpp: 100, tags: ['meat', 'pork'] }),
  i('wiener_wuerstchen', 'Wiener Würstchen', 'meat_fish', 'g', [272, 13.0, 1.0, 24.0], [400, 'g', 329], { role: 'protein', syn: ['wiener', 'würstchen', 'wienerle', 'frankfurter', 'frankfurter würstchen', 'bockwurst', 'saitenwürstchen', 'hot dog würstchen', 'wiener sausages'], bring: 'Frankfurter', gpp: 50, tags: ['meat', 'pork', 'beef'] }),
  i('lammhack', 'Lammhackfleisch', 'meat_fish', 'g', [248, 17.0, 0, 20.0], [400, 'g', 649], { role: 'protein', syn: ['lammhack', 'lammgehacktes', 'hackfleisch vom lamm', 'ground lamb', 'minced lamb', 'lamb mince'], bring: 'Hackfleisch', tags: ['meat', 'lamb'] }),

  // ───────────────────────────── Fisch ─────────────────────────────
  i('lachsfilet', 'Lachsfilet', 'meat_fish', 'g', [202, 20.0, 0, 13.5], [250, 'g', 599], { role: 'protein', syn: ['lachs', 'lachsfilets', 'frischer lachs', 'lachssteak', 'wildlachs', 'wildlachsfilet', 'salmon', 'salmon fillet', 'salmon fillets'], bring: 'Lachs', gpp: 125, tags: ['fish', 'anti_inflammatory'] }),
  i('raeucherlachs', 'Räucherlachs', 'meat_fish', 'g', [178, 22.0, 0, 10.0], [200, 'g', 449], { role: 'protein', syn: ['geräucherter lachs', 'lachs geräuchert', 'stremellachs', 'smoked salmon'], bring: 'Lachs', gpp: 25, tags: ['fish', 'anti_inflammatory'] }),
  i('kabeljaufilet', 'Kabeljaufilet', 'meat_fish', 'g', [77, 17.5, 0, 0.7], [400, 'g', 649], { role: 'protein', syn: ['kabeljau', 'dorsch', 'dorschfilet', 'seelachs', 'seelachsfilet', 'alaska-seelachs', 'weißfisch', 'weißfischfilet', 'fischfilet', 'cod', 'cod fillet', 'white fish'], bring: 'Fisch', gpp: 130, tags: ['fish'] }),
  i('makrele', 'Makrele (geräuchert)', 'meat_fish', 'g', [300, 20.0, 0, 24.5], [200, 'g', 299], { role: 'protein', syn: ['makrele', 'makrelenfilet', 'makrelenfilets', 'räuchermakrele', 'geräucherte makrele', 'mackerel', 'smoked mackerel'], bring: 'Fisch', gpp: 100, tags: ['fish', 'anti_inflammatory'] }),

  // ───────────────────────────── Kühlregal: Milchprodukte & Eier ─────────────────────────────
  i('eier', 'Eier', 'dairy', 'stk', [152, 12.5, 0.7, 11.0], [10, 'stk', 299], { role: 'protein', syn: ['ei', 'hühnerei', 'hühnereier', 'eier größe m', 'bio-eier', 'bio eier', 'freilandeier', 'egg', 'eggs'], gpp: 60, tags: ['egg'] }),
  i('milch', 'Milch', 'dairy', 'ml', [64, 3.4, 4.8, 3.5], [1000, 'ml', 119], { role: 'dairy', syn: ['vollmilch', 'kuhmilch', 'frischmilch', 'h-milch', 'fettarme milch', 'milch 1,5 %', 'milch 3,5 %', 'whole milk', 'milk'], tags: ['dairy', 'high_fodmap'] }),
  i('sahne', 'Sahne', 'dairy', 'ml', [292, 2.4, 3.2, 30.0], [200, 'ml', 99], { role: 'dairy', syn: ['schlagsahne', 'süße sahne', 'suesse sahne', 'kochsahne', 'sahne zum kochen', 'schlagobers', 'rahm', 'cream', 'heavy cream', 'whipping cream', 'double cream', 'single cream'], gpp: 200, tags: ['dairy', 'high_fodmap'] }),
  i('butter', 'Butter', 'dairy', 'g', [743, 0.7, 0.6, 82.0], [250, 'g', 229], { role: 'fat', syn: ['süßrahmbutter', 'sauerrahmbutter', 'markenbutter', 'weiche butter', 'kalte butter', 'gesalzene butter', 'unsalted butter'], gpp: 250, tags: ['dairy'] }),
  i('margarine', 'Margarine', 'dairy', 'g', [722, 0.2, 0.4, 80.0], [500, 'g', 199], { role: 'fat', syn: ['pflanzenmargarine', 'vegane butter', 'pflanzliche butter', 'backmargarine', 'vegan butter'], gpp: 500, tags: ['seed_oil'] }),
  i('parmesan', 'Parmesan', 'dairy', 'g', [398, 33.0, 0, 29.5], [200, 'g', 449], { role: 'dairy', syn: ['parmigiano', 'parmigiano reggiano', 'parmesankäse', 'geriebener parmesan', 'parmesan gerieben', 'grana padano', 'hartkäse', 'italienischer hartkäse', 'parmesan cheese'], tags: ['dairy'] }),
  i('mozzarella', 'Mozzarella', 'dairy', 'g', [245, 18.0, 1.5, 18.5], [125, 'g', 89], { role: 'dairy', syn: ['mozzarellakugel', 'mozzarellakugeln', 'mozzarella kugel', 'büffelmozzarella', 'mini-mozzarella', 'mini mozzarella', 'mozzarella cheese'], gpp: 125, tags: ['dairy'] }),
  i('reibekaese', 'Reibekäse', 'dairy', 'g', [350, 25.0, 0.5, 27.5], [200, 'g', 199], { role: 'dairy', syn: ['geriebener käse', 'streukäse', 'käse gerieben', 'geriebener emmentaler', 'emmentaler gerieben', 'geriebener mozzarella', 'mozzarella gerieben', 'pizzakäse', 'gratinkäse', 'emmentaler', 'grated cheese', 'shredded cheese'], bring: 'Reibkäse', gpp: 200, tags: ['dairy'] }),
  i('gouda', 'Gouda', 'dairy', 'g', [357, 24.0, 0, 29.0], [250, 'g', 249], { role: 'dairy', syn: ['goudakäse', 'junger gouda', 'mittelalter gouda', 'gouda gerieben', 'geriebener gouda', 'gouda scheiben', 'butterkäse', 'edamer', 'schnittkäse', 'käsescheiben', 'käse', 'gouda cheese', 'cheese'], gpp: 25, tags: ['dairy'] }),
  i('cheddar', 'Cheddar', 'dairy', 'g', [399, 25.0, 0.5, 33.0], [200, 'g', 249], { role: 'dairy', syn: ['cheddarkäse', 'cheddar gerieben', 'geriebener cheddar', 'cheddarscheiben', 'cheddar cheese'], gpp: 20, tags: ['dairy'] }),
  i('feta', 'Feta', 'dairy', 'g', [266, 16.0, 1.0, 22.0], [200, 'g', 229], { role: 'dairy', syn: ['fetakäse', 'feta-käse', 'hirtenkäse', 'schafskäse', 'weißkäse', 'feta cheese'], gpp: 200, tags: ['dairy'] }),
  i('halloumi', 'Halloumi', 'dairy', 'g', [321, 22.0, 2.0, 25.0], [225, 'g', 299], { role: 'dairy', syn: ['grillkäse', 'halloumi käse', 'haloumi', 'hellim'], gpp: 225, tags: ['dairy'] }),
  i('joghurt', 'Naturjoghurt', 'dairy', 'g', [66, 3.8, 4.7, 3.5], [500, 'g', 99], { role: 'dairy', syn: ['joghurt', 'jogurt', 'joghurt natur', 'vollmilchjoghurt', 'yoghurt', 'yogurt', 'plain yogurt', 'natural yoghurt'], bring: 'Joghurt', gpp: 150, tags: ['dairy', 'high_fodmap'] }),
  i('griechischer_joghurt', 'Griechischer Joghurt', 'dairy', 'g', [129, 6.0, 3.8, 10.0], [500, 'g', 179], { role: 'dairy', syn: ['joghurt griechischer art', 'griechischer naturjoghurt', 'griechischer jogurt', 'sahnejoghurt', 'greek yogurt', 'greek yoghurt'], bring: 'Joghurt', gpp: 150, tags: ['dairy', 'high_fodmap'] }),
  i('skyr', 'Skyr', 'dairy', 'g', [62, 11.0, 4.0, 0.2], [450, 'g', 149], { role: 'dairy', syn: ['skyr natur', 'isländischer skyr'], gpp: 450, tags: ['dairy', 'high_fodmap'] }),
  i('quark', 'Magerquark', 'dairy', 'g', [67, 12.0, 4.0, 0.3], [500, 'g', 119], { role: 'dairy', syn: ['quark', 'speisequark', 'topfen', 'magertopfen', 'quark mager', 'low fat quark', 'curd'], bring: 'Quark', gpp: 250, tags: ['dairy', 'high_fodmap'] }),
  i('huettenkaese', 'Hüttenkäse', 'dairy', 'g', [98, 12.5, 2.5, 4.3], [200, 'g', 99], { role: 'dairy', syn: ['körniger frischkäse', 'koerniger frischkaese', 'cottage cheese', 'hüttenkaese'], gpp: 200, tags: ['dairy'] }),
  i('sojajoghurt', 'Sojajoghurt', 'dairy', 'g', [50, 4.0, 2.1, 2.3], [500, 'g', 149], { role: 'dairy', syn: ['soja joghurt', 'sojajogurt', 'joghurtalternative soja', 'soja-joghurt'], gpp: 500, tags: ['soy'] }),
  i('creme_fraiche', 'Crème fraîche', 'dairy', 'g', [290, 2.4, 2.5, 30.0], [200, 'g', 119], { role: 'dairy', syn: ['creme fraiche', 'crème fraiche', 'creme fraîche', 'creme double', 'crème double'], bring: 'Creme fraiche', gpp: 200, tags: ['dairy', 'high_fodmap'] }),
  i('schmand', 'Schmand', 'dairy', 'g', [239, 2.6, 3.2, 24.0], [200, 'g', 79], { role: 'dairy', syn: ['schmant', 'sauerrahm', 'saure sahne', 'saurer rahm', 'sour cream'], bring: 'Sauerrahm', gpp: 200, tags: ['dairy', 'high_fodmap'] }),
  i('frischkaese', 'Frischkäse', 'dairy', 'g', [227, 5.5, 4.0, 21.0], [200, 'g', 129], { role: 'dairy', syn: ['doppelrahmfrischkäse', 'frischkäse natur', 'philadelphia', 'kräuterfrischkäse', 'cream cheese'], gpp: 200, tags: ['dairy', 'high_fodmap'] }),
  i('ricotta', 'Ricotta', 'dairy', 'g', [160, 9.5, 3.5, 12.0], [250, 'g', 149], { role: 'dairy', syn: ['ricottakäse', 'ricotta cheese'], gpp: 250, tags: ['dairy', 'high_fodmap'] }),

  // ───────────────────────────── Kühlregal: vegetarische Proteine, Teigwaren ─────────────────────────────
  i('tofu', 'Tofu', 'dairy', 'g', [130, 14.0, 1.5, 7.5], [400, 'g', 229], { role: 'protein', syn: ['naturtofu', 'tofu natur', 'fester tofu', 'räuchertofu', 'tofu geräuchert', 'firm tofu', 'bean curd'], gpp: 200, tags: ['soy'] }),
  i('tempeh', 'Tempeh', 'dairy', 'g', [192, 19.0, 3.0, 11.0], [200, 'g', 299], { role: 'protein', syn: ['tempe', 'tempeh natur', 'soja tempeh'], gpp: 200, tags: ['soy'] }),
  i('hummus', 'Hummus', 'dairy', 'g', [270, 7.0, 10.0, 21.5], [200, 'g', 149], { role: 'sauce', syn: ['humus', 'hommus', 'hummus natur', 'kichererbsenmus'], gpp: 200, tags: ['seed_oil', 'high_fodmap', 'legume'] }),
  i('gnocchi', 'Gnocchi', 'dairy', 'g', [165, 4.0, 35.0, 0.8], [500, 'g', 149], { role: 'carb', syn: ['kartoffelgnocchi', 'frische gnocchi', 'gnocchis', 'potato gnocchi'], gpp: 500, tags: ['gluten', 'high_fodmap'] }),
  i('spaetzle', 'Spätzle', 'dairy', 'g', [165, 6.0, 30.0, 2.0], [500, 'g', 169], { role: 'carb', syn: ['eierspätzle', 'knöpfle', 'frische spätzle', 'spaetzle'], gpp: 500, tags: ['egg', 'gluten', 'high_fodmap'] }),
  i('blaetterteig', 'Blätterteig', 'dairy', 'g', [382, 5.5, 36.0, 24.0], [275, 'g', 129], { role: 'carb', syn: ['blätterteigrolle', 'frischer blätterteig', 'blaetterteig', 'puff pastry'], gpp: 275, tags: ['gluten', 'seed_oil', 'high_fodmap'] }),

  // ───────────────────────────── Tiefkühl ─────────────────────────────
  i('erbsen', 'Erbsen (TK)', 'frozen', 'g', [80, 5.5, 10.0, 0.5], [450, 'g', 129], { role: 'vegetable', syn: ['erbsen', 'erbse', 'tk-erbsen', 'tk erbsen', 'grüne erbsen', 'tiefkühlerbsen', 'peas', 'green peas', 'frozen peas'], bring: 'Erbsen', tags: ['high_fodmap', 'legume'] }),
  i('spinat_tk', 'Blattspinat (TK)', 'frozen', 'g', [25, 2.8, 0.8, 0.4], [450, 'g', 149], { role: 'vegetable', syn: ['tk-spinat', 'tk spinat', 'tiefkühlspinat', 'spinat tk', 'blattspinat tk', 'frozen spinach'], bring: 'Spinat', tags: ['anti_inflammatory'] }),
  i('beeren_tk', 'Beerenmischung (TK)', 'frozen', 'g', [45, 0.9, 7.5, 0.4], [500, 'g', 299], { role: 'fruit', syn: ['tk-beeren', 'tk beeren', 'beeren', 'beerenmix', 'beerenmischung', 'gemischte beeren', 'tiefkühlbeeren', 'waldbeeren', 'frozen berries', 'mixed berries'], bring: 'Beeren', tags: ['anti_inflammatory'] }),
  i('garnelen', 'Garnelen', 'frozen', 'g', [83, 18.0, 0.5, 1.0], [250, 'g', 499], { role: 'protein', syn: ['garnele', 'shrimps', 'shrimp', 'scampi', 'gambas', 'riesengarnelen', 'tk-garnelen', 'crevetten', 'krabben', 'king prawns', 'prawns'], gpp: 10, tags: ['seafood'] }),
  i('tintenfisch', 'Tintenfischringe (TK)', 'frozen', 'g', [80, 15.0, 1.5, 1.2], [400, 'g', 499], { role: 'protein', syn: ['tintenfisch', 'tintenfischringe', 'tintenfischtuben', 'calamari', 'calamares', 'kalmar', 'squid'], tags: ['seafood'] }),
  i('fischstaebchen', 'Fischstäbchen', 'frozen', 'g', [192, 13.0, 17.0, 8.0], [450, 'g', 299], { role: 'protein', syn: ['fischstäbchen tk', 'fischstaebchen', 'fish fingers', 'fish sticks'], gpp: 30, tags: ['fish', 'gluten', 'seed_oil', 'high_fodmap'] }),
  i('edamame', 'Edamame (TK)', 'frozen', 'g', [121, 11.9, 3.7, 5.2], [400, 'g', 299], { role: 'protein', syn: ['edamame', 'sojabohnen', 'edamame bohnen', 'edamamebohnen'], tags: ['soy', 'legume'] }),

  // ───────────────────────────── Trockenware ─────────────────────────────
  i('nudeln', 'Nudeln', 'dry', 'g', [355, 12.5, 71.0, 1.5], [500, 'g', 119], { role: 'carb', syn: ['nudel', 'pasta', 'penne', 'fusilli', 'farfalle', 'rigatoni', 'makkaroni', 'maccheroni', 'hartweizennudeln', 'spirelli', 'tagliatelle', 'bandnudeln', 'linguine', 'hörnchennudeln', 'noodles'], tags: ['gluten', 'high_fodmap'] }),
  i('spaghetti', 'Spaghetti', 'dry', 'g', [355, 12.5, 71.0, 1.5], [500, 'g', 119], { role: 'carb', syn: ['spaghettini', 'spagetti', 'capellini'], tags: ['gluten', 'high_fodmap'] }),
  i('vollkornnudeln', 'Vollkornnudeln', 'dry', 'g', [343, 13.5, 62.0, 2.5], [500, 'g', 149], { role: 'carb', syn: ['vollkornpasta', 'vollkorn nudeln', 'vollkorn-nudeln', 'vollkornspaghetti', 'vollkorn spaghetti', 'vollkornpenne', 'vollkorn penne', 'dinkelvollkornnudeln', 'dinkelnudeln', 'whole wheat pasta', 'wholemeal pasta', 'whole grain pasta'], bring: 'Nudeln', tags: ['gluten', 'high_fodmap', 'whole_grain'] }),
  i('lasagneplatten', 'Lasagneplatten', 'dry', 'g', [355, 12.0, 72.0, 1.5], [500, 'g', 149], { role: 'carb', syn: ['lasagneblätter', 'lasagne platten', 'lasagne blätter', 'lasagne-platten', 'lasagne sheets', 'lasagna sheets'], bring: 'Lasagne', gpp: 18, tags: ['gluten', 'high_fodmap'] }),
  i('reisnudeln', 'Reisnudeln', 'dry', 'g', [355, 6.5, 80.0, 0.6], [250, 'g', 199], { role: 'carb', syn: ['reisbandnudeln', 'reis-nudeln', 'reis vermicelli', 'pad thai nudeln', 'rice noodles'] }),
  i('mie_nudeln', 'Mie-Nudeln', 'dry', 'g', [350, 12.0, 70.0, 2.0], [250, 'g', 129], { role: 'carb', syn: ['mienudeln', 'mie nudeln', 'asia nudeln', 'asianudeln', 'wok nudeln', 'woknudeln', 'ramen nudeln', 'ramennudeln', 'instantnudeln', 'egg noodles'], tags: ['egg', 'gluten', 'high_fodmap'] }),
  i('reis', 'Reis', 'dry', 'g', [350, 7.0, 78.0, 0.6], [1000, 'g', 199], { role: 'carb', syn: ['langkornreis', 'basmatireis', 'basmati', 'basmati reis', 'basmati-reis', 'jasminreis', 'jasmin reis', 'duftreis', 'parboiled reis', 'weißer reis', 'weisser reis', 'rice', 'basmati rice', 'white rice'] }),
  i('vollkornreis', 'Vollkornreis', 'dry', 'g', [353, 7.5, 73.0, 2.7], [500, 'g', 149], { role: 'carb', syn: ['naturreis', 'brauner reis', 'vollkorn reis', 'vollkorn-reis', 'brown rice'], bring: 'Reis', tags: ['whole_grain'] }),
  i('risottoreis', 'Risottoreis', 'dry', 'g', [350, 7.0, 78.0, 0.6], [500, 'g', 179], { role: 'carb', syn: ['risotto reis', 'risotto-reis', 'arborio', 'arborio reis', 'rundkornreis', 'carnaroli', 'risotto rice'] }),
  i('couscous', 'Couscous', 'dry', 'g', [352, 12.0, 70.0, 1.8], [500, 'g', 149], { role: 'carb', syn: ['cous cous', 'cous-cous', 'kuskus', 'instant couscous'], tags: ['gluten', 'high_fodmap'] }),
  i('bulgur', 'Bulgur', 'dry', 'g', [345, 12.0, 69.0, 1.5], [500, 'g', 149], { role: 'carb', syn: ['bulghur', 'weizengrütze', 'bulgurweizen', 'burghul'], tags: ['gluten', 'high_fodmap', 'whole_grain'] }),
  i('quinoa', 'Quinoa', 'dry', 'g', [360, 13.0, 62.0, 6.0], [400, 'g', 299], { role: 'carb', syn: ['quinoa weiß', 'weiße quinoa', 'quinoa tricolore', 'bunte quinoa', 'rote quinoa', 'kinoa'], tags: ['whole_grain'] }),
  i('hirse', 'Hirse', 'dry', 'g', [357, 10.5, 69.0, 3.9], [500, 'g', 199], { role: 'carb', syn: ['goldhirse', 'hirsekörner', 'millet'], tags: ['whole_grain'] }),
  i('haferflocken', 'Haferflocken', 'dry', 'g', [372, 13.5, 58.7, 7.0], [500, 'g', 99], { role: 'carb', syn: ['zarte haferflocken', 'kernige haferflocken', 'haferflocken zart', 'haferflocken kernig', 'vollkornhaferflocken', 'hafer', 'oats', 'rolled oats', 'oatmeal', 'porridge oats'], tags: ['gluten', 'whole_grain'] }),
  i('proteinpulver_whey', 'Whey-Proteinpulver', 'dry', 'g', [380, 78.0, 6.0, 5.0], [1000, 'g', 2499], { role: 'protein', syn: ['whey', 'whey protein', 'wheyprotein', 'proteinpulver', 'eiweißpulver', 'eiweisspulver', 'molkenprotein'], bring: 'Proteinpulver', gpp: 30, tags: ['dairy'] }),
  i('proteinpulver_vegan', 'Veganes Proteinpulver', 'dry', 'g', [380, 75.0, 5.0, 6.0], [1000, 'g', 2499], { role: 'protein', syn: ['veganes protein', 'erbsenprotein', 'pflanzliches proteinpulver', 'vegan protein'], bring: 'Proteinpulver', gpp: 30 }),
  i('linsen_rot', 'Rote Linsen', 'dry', 'g', [340, 25.0, 50.0, 1.5], [500, 'g', 199], { role: 'protein', syn: ['rote linse', 'linsen rot', 'rote linsen getrocknet', 'red lentils'], bring: 'Linsen', tags: ['high_fodmap', 'legume'] }),
  i('linsen_braun', 'Tellerlinsen', 'dry', 'g', [310, 23.5, 41.0, 1.5], [500, 'g', 149], { role: 'protein', syn: ['braune linsen', 'linsen', 'grüne linsen', 'berglinsen', 'belugalinsen', 'linsen getrocknet', 'brown lentils', 'green lentils', 'lentils'], bring: 'Linsen', tags: ['high_fodmap', 'legume'] }),
  i('paniermehl', 'Paniermehl', 'dry', 'g', [358, 11.0, 73.0, 2.0], [400, 'g', 99], { role: 'other', syn: ['semmelbrösel', 'semmelbroesel', 'brösel', 'weckmehl', 'panko', 'breadcrumbs', 'bread crumbs'], bring: 'Semmelbrösel', tags: ['gluten', 'high_fodmap'] }),

  // ───────────────────────────── Konserven & Gläser ─────────────────────────────
  i('gehackte_tomaten', 'Gehackte Tomaten (Dose)', 'canned', 'stk', [24, 1.2, 3.6, 0.2], [1, 'stk', 99], { role: 'sauce', syn: ['gehackte tomaten', 'tomaten gehackt', 'stückige tomaten', 'tomaten stückig', 'tomaten in stücken', 'dosentomaten', 'tomaten aus der dose', 'tomaten dose', 'geschälte tomaten', 'pizzatomaten', 'chopped tomatoes', 'canned tomatoes', 'diced tomatoes', 'tinned tomatoes'], bring: 'Dosentomaten', gpp: 400 }),
  i('passierte_tomaten', 'Passierte Tomaten', 'canned', 'g', [29, 1.4, 4.5, 0.3], [500, 'g', 89], { role: 'sauce', syn: ['passata', 'tomatenpassata', 'tomaten passiert', 'tomatenpüree', 'tomato passata', 'sieved tomatoes'], gpp: 500 }),
  i('tomatenmark', 'Tomatenmark', 'canned', 'g', [88, 4.5, 15.0, 0.5], [200, 'g', 99], { role: 'sauce', syn: ['tomatenmark 2-fach konzentriert', 'tomatenmark dreifach konzentriert', 'tomaten mark', 'tomato paste', 'tomato concentrate'], pantry: true }),
  i('kokosmilch', 'Kokosmilch', 'canned', 'ml', [185, 1.8, 2.8, 18.5], [400, 'ml', 149], { role: 'sauce', syn: ['kokosnussmilch', 'cremige kokosmilch', 'kokosmilch dose', 'coconut milk'], gpp: 400 }),
  i('kichererbsen', 'Kichererbsen (Dose)', 'canned', 'stk', [120, 7.0, 15.0, 2.5], [1, 'stk', 89], { role: 'protein', syn: ['kichererbsen', 'kichererbse', 'kichererbsen aus der dose', 'kichererbsen dose', 'gekochte kichererbsen', 'kichererbsen gekocht', 'chickpeas', 'chick peas', 'garbanzo beans'], bring: 'Kichererbsen', gpp: 240, tags: ['high_fodmap', 'legume'] }),
  i('kidneybohnen', 'Kidneybohnen (Dose)', 'canned', 'stk', [100, 7.5, 12.5, 0.6], [1, 'stk', 89], { role: 'protein', syn: ['kidneybohnen', 'kidneybohne', 'kidney bohnen', 'kidney-bohnen', 'rote bohnen', 'rote kidneybohnen', 'kidney beans', 'red kidney beans'], bring: 'Bohnen', gpp: 255, tags: ['high_fodmap', 'legume'] }),
  i('weisse_bohnen', 'Weiße Bohnen (Dose)', 'canned', 'stk', [92, 6.5, 11.5, 0.5], [1, 'stk', 89], { role: 'protein', syn: ['weiße bohnen', 'weisse bohnen', 'weiße bohne', 'cannellini bohnen', 'cannellini-bohnen', 'cannellinibohnen', 'riesenbohnen', 'butterbohnen', 'white beans', 'cannellini beans'], bring: 'Bohnen', gpp: 250, tags: ['high_fodmap', 'legume'] }),
  i('schwarze_bohnen', 'Schwarze Bohnen (Dose)', 'canned', 'stk', [96, 7.0, 12.0, 0.5], [1, 'stk', 99], { role: 'protein', syn: ['schwarze bohnen', 'schwarze bohne', 'schwarze bohnen dose', 'black beans'], bring: 'Bohnen', gpp: 240, tags: ['high_fodmap', 'legume'] }),
  i('mais', 'Mais (Dose)', 'canned', 'stk', [78, 2.9, 12.6, 1.5], [1, 'stk', 99], { role: 'vegetable', syn: ['mais', 'maiskörner', 'gemüsemais', 'zuckermais', 'dosenmais', 'mais aus der dose', 'corn', 'sweetcorn', 'sweet corn'], bring: 'Mais', gpp: 285 }),
  i('thunfisch_dose', 'Thunfisch (Dose)', 'canned', 'stk', [109, 25.0, 0, 1.0], [1, 'stk', 149], { role: 'protein', syn: ['thunfisch', 'thunfisch aus der dose', 'dosenthunfisch', 'thunfisch im eigenen saft', 'thunfisch in öl', 'tunfisch', 'tuna', 'canned tuna'], bring: 'Thunfisch', gpp: 130, tags: ['fish'] }),
  i('oliven', 'Oliven', 'canned', 'g', [135, 1.0, 1.8, 13.5], [160, 'g', 149], { role: 'vegetable', syn: ['olive', 'schwarze oliven', 'grüne oliven', 'kalamata oliven', 'kalamata-oliven', 'entsteinte oliven', 'olives'], gpp: 4 }),
  i('kapern', 'Kapern', 'canned', 'g', [25, 2.4, 1.7, 0.9], [60, 'g', 129], { role: 'other', syn: ['kaper', 'capers'] }),
  i('getrocknete_tomaten', 'Getrocknete Tomaten (in Öl)', 'canned', 'g', [210, 5.0, 17.0, 13.0], [150, 'g', 229], { role: 'vegetable', syn: ['getrocknete tomaten', 'getrocknete tomate', 'sonnengetrocknete tomaten', 'tomaten getrocknet', 'sun-dried tomatoes', 'sundried tomatoes'], bring: 'getrocknete Tomaten', gpp: 8, tags: ['seed_oil'] }),
  i('gewuerzgurken', 'Gewürzgurken', 'canned', 'g', [22, 0.6, 4.0, 0.2], [360, 'g', 129], { role: 'vegetable', syn: ['gewürzgurke', 'essiggurken', 'essiggurke', 'saure gurken', 'cornichons', 'gurken eingelegt', 'pickles', 'gherkins'], bring: 'Essiggurken', gpp: 30, tags: ['added_sugar'] }),
  i('sauerkraut', 'Sauerkraut', 'canned', 'g', [19, 1.2, 1.5, 0.3], [500, 'g', 99], { role: 'vegetable', syn: ['weinsauerkraut', 'sauerkohl'] }),

  // ───────────────────────────── Brot & Backwaren ─────────────────────────────
  i('brot', 'Brot', 'bakery', 'g', [225, 7.0, 44.0, 1.5], [500, 'g', 199], { role: 'carb', syn: ['mischbrot', 'roggenmischbrot', 'weizenmischbrot', 'graubrot', 'bauernbrot', 'brotscheibe', 'brotscheiben', 'weißbrot', 'weissbrot', 'sauerteigbrot', 'bread', 'sourdough bread'], gpp: 50, tags: ['gluten', 'high_fodmap'] }),
  i('vollkornbrot', 'Vollkornbrot', 'bakery', 'g', [211, 7.5, 38.0, 1.5], [500, 'g', 179], { role: 'carb', syn: ['vollkorn brot', 'roggenvollkornbrot', 'dinkelvollkornbrot', 'körnerbrot', 'schwarzbrot', 'whole grain bread', 'wholemeal bread'], bring: 'Brot', gpp: 50, tags: ['gluten', 'high_fodmap', 'whole_grain'] }),
  i('toastbrot', 'Toastbrot', 'bakery', 'g', [262, 8.0, 48.0, 4.0], [500, 'g', 129], { role: 'carb', syn: ['toast', 'toastscheiben', 'buttertoast', 'sandwichtoast', 'vollkorntoast', 'toast bread', 'sandwich bread'], bring: 'Toast', gpp: 25, tags: ['gluten', 'high_fodmap'] }),
  i('broetchen', 'Brötchen', 'bakery', 'stk', [272, 9.0, 55.0, 1.5], [6, 'stk', 159], { role: 'carb', syn: ['semmel', 'semmeln', 'schrippen', 'weck', 'wecken', 'rundstück', 'aufbackbrötchen', 'weizenbrötchen', 'broetchen', 'bread rolls', 'buns'], gpp: 60, tags: ['gluten', 'high_fodmap'] }),
  i('burger_broetchen', 'Burgerbrötchen', 'bakery', 'stk', [278, 9.0, 50.0, 4.5], [6, 'stk', 149], { role: 'carb', syn: ['burger buns', 'burgerbuns', 'burger bun', 'hamburgerbrötchen', 'burger brötchen', 'hamburger buns'], bring: 'Brötchen', gpp: 50, tags: ['gluten', 'high_fodmap'] }),
  i('baguette', 'Baguette', 'bakery', 'stk', [270, 9.0, 55.0, 1.2], [1, 'stk', 129], { role: 'carb', syn: ['baguettebrot', 'baguettes', 'stangenweißbrot', 'ciabatta', 'french bread'], gpp: 250, tags: ['gluten', 'high_fodmap'] }),
  i('tortilla_wraps', 'Tortilla-Wraps', 'bakery', 'stk', [298, 8.0, 50.0, 7.0], [6, 'stk', 149], { role: 'carb', syn: ['wraps', 'wrap', 'tortillas', 'tortilla', 'tortilla wraps', 'tortilla wrap', 'weizentortillas', 'weizentortilla', 'weizenwraps', 'tortillafladen', 'flour tortillas'], gpp: 62, tags: ['gluten', 'high_fodmap'] }),
  i('fladenbrot', 'Fladenbrot', 'bakery', 'stk', [255, 8.5, 50.0, 2.0], [1, 'stk', 149], { role: 'carb', syn: ['pide', 'türkisches fladenbrot', 'flatbread'], gpp: 400, tags: ['gluten', 'high_fodmap'] }),

  // ───────────────────────────── Gewürze & getrocknete Kräuter ─────────────────────────────
  i('salz', 'Salz', 'spices', 'g', [0, 0, 0, 0], [500, 'g', 49], { role: 'spice', syn: ['speisesalz', 'meersalz', 'jodsalz', 'tafelsalz', 'salt', 'sea salt'], pantry: true }),
  i('pfeffer', 'Pfeffer', 'spices', 'g', [251, 10.4, 38.7, 3.3], [50, 'g', 149], { role: 'spice', syn: ['schwarzer pfeffer', 'pfeffer schwarz', 'gemahlener pfeffer', 'pfefferkörner', 'black pepper', 'pepper'], pantry: true }),
  i('paprikapulver', 'Paprikapulver', 'spices', 'g', [282, 14.1, 19.1, 12.9], [50, 'g', 119], { role: 'spice', syn: ['paprika edelsüß', 'paprikapulver edelsüß', 'edelsüßes paprikapulver', 'paprika gemahlen', 'paprikapulver rosenscharf', 'rosenpaprika', 'sweet paprika', 'paprika powder'], pantry: true }),
  i('paprikapulver_geraeuchert', 'Paprikapulver geräuchert', 'spices', 'g', [282, 14.1, 19.1, 12.9], [50, 'g', 249], { role: 'spice', syn: ['geräuchertes paprikapulver', 'räucherpaprika', 'pimentón', 'pimenton de la vera', 'smoked paprika'] }),
  i('currypulver', 'Currypulver', 'spices', 'g', [325, 12.7, 25.0, 13.8], [50, 'g', 129], { role: 'spice', syn: ['curry', 'currygewürz', 'curry gewürz', 'curry pulver', 'curry powder'], pantry: true }),
  i('kreuzkuemmel', 'Kreuzkümmel', 'spices', 'g', [375, 17.8, 33.7, 22.3], [40, 'g', 149], { role: 'spice', syn: ['kreuzkümmel gemahlen', 'gemahlener kreuzkümmel', 'kreuzkuemmel', 'kumin', 'cumin', 'cumin gemahlen', 'ground cumin'], pantry: true }),
  i('kurkuma', 'Kurkuma', 'spices', 'g', [312, 9.7, 44.4, 3.3], [40, 'g', 149], { role: 'spice', syn: ['kurkuma gemahlen', 'kurkumapulver', 'gelbwurz', 'turmeric'], tags: ['anti_inflammatory'], pantry: true }),
  i('koriander_gemahlen', 'Koriander gemahlen', 'spices', 'g', [298, 12.4, 13.0, 17.8], [35, 'g', 129], { role: 'spice', syn: ['gemahlener koriander', 'koriandersamen', 'koriandersaat', 'ground coriander', 'coriander seeds'] }),
  i('garam_masala', 'Garam Masala', 'spices', 'g', [330, 12.0, 30.0, 14.0], [40, 'g', 199], { role: 'spice', syn: ['garam-masala', 'garam masala gewürz'] }),
  i('chiliflocken', 'Chiliflocken', 'spices', 'g', [318, 12.0, 29.4, 17.3], [35, 'g', 149], { role: 'spice', syn: ['chili flocken', 'chilipulver', 'chili gemahlen', 'getrocknete chili', 'cayennepfeffer', 'pul biber', 'chiliflakes', 'chili flakes', 'chilli flakes', 'chili powder', 'cayenne pepper'], tags: ['spicy'], pantry: true }),
  i('zimt', 'Zimt', 'spices', 'g', [247, 4.0, 27.5, 1.2], [40, 'g', 119], { role: 'spice', syn: ['zimtpulver', 'gemahlener zimt', 'zimt gemahlen', 'ceylon zimt', 'zimtstange', 'zimtstangen', 'cinnamon'], pantry: true }),
  i('muskatnuss', 'Muskatnuss', 'spices', 'g', [525, 5.8, 28.5, 36.3], [30, 'g', 149], { role: 'spice', syn: ['muskat', 'muskatnuss gemahlen', 'geriebene muskatnuss', 'nutmeg'], pantry: true }),
  i('lorbeerblaetter', 'Lorbeerblätter', 'spices', 'g', [313, 7.6, 48.6, 8.4], [5, 'g', 99], { role: 'herb', syn: ['lorbeerblatt', 'lorbeer', 'bay leaf', 'bay leaves'], gpp: 0.2, pantry: true }),
  i('oregano', 'Oregano', 'spices', 'g', [265, 9.0, 26.4, 4.3], [15, 'g', 99], { role: 'herb', syn: ['oregano getrocknet', 'getrockneter oregano', 'origano', 'dried oregano'], pantry: true }),
  i('thymian', 'Thymian', 'spices', 'g', [276, 9.1, 26.9, 7.4], [15, 'g', 99], { role: 'herb', syn: ['thymian getrocknet', 'getrockneter thymian', 'thymian gerebelt', 'frischer thymian', 'thymianzweig', 'thymianzweige', 'thyme', 'dried thyme'], gpp: 1, pantry: true }),
  i('rosmarin', 'Rosmarin', 'spices', 'g', [331, 4.9, 21.5, 15.2], [20, 'g', 99], { role: 'herb', syn: ['rosmarin getrocknet', 'getrockneter rosmarin', 'frischer rosmarin', 'rosmarinzweig', 'rosmarinzweige', 'rosmarinnadeln', 'rosemary', 'dried rosemary'], gpp: 2, pantry: true }),
  i('majoran', 'Majoran', 'spices', 'g', [271, 12.7, 20.3, 7.0], [10, 'g', 99], { role: 'herb', syn: ['majoran getrocknet', 'getrockneter majoran', 'marjoram'], pantry: true }),
  i('italienische_kraeuter', 'Italienische Kräuter', 'spices', 'g', [270, 10.0, 25.0, 6.0], [20, 'g', 129], { role: 'herb', syn: ['italienische kräutermischung', 'kräuter italienisch', 'italienische kräuter getrocknet', 'kräuter der provence', 'mediterrane kräuter', 'italian seasoning', 'herbes de provence'], pantry: true }),

  // ───────────────────────────── Öle & Essig ─────────────────────────────
  i('olivenoel', 'Olivenöl', 'spices', 'ml', [884, 0, 0, 100], [500, 'ml', 699], { role: 'fat', syn: ['natives olivenöl', 'natives olivenöl extra', 'olivenöl extra vergine', 'olivenoel', 'olive oil', 'extra virgin olive oil', 'evoo'], tags: ['anti_inflammatory'], pantry: true }),
  i('rapsoel', 'Rapsöl', 'spices', 'ml', [884, 0, 0, 100], [1000, 'ml', 199], { role: 'fat', syn: ['raps-öl', 'rapskernöl', 'rapsoel', 'pflanzenöl', 'neutrales öl', 'neutrales pflanzenöl', 'bratöl', 'öl', 'canola oil', 'rapeseed oil', 'vegetable oil'], bring: 'Öl', tags: ['seed_oil'], pantry: true }),
  i('sonnenblumenoel', 'Sonnenblumenöl', 'spices', 'ml', [884, 0, 0, 100], [1000, 'ml', 189], { role: 'fat', syn: ['sonnenblumen-öl', 'sonnenblumenoel', 'frittieröl', 'sunflower oil'], bring: 'Öl', tags: ['seed_oil'], pantry: true }),
  i('sesamoel', 'Sesamöl', 'spices', 'ml', [884, 0, 0, 100], [250, 'ml', 349], { role: 'fat', syn: ['geröstetes sesamöl', 'sesam-öl', 'sesamoel', 'sesame oil', 'toasted sesame oil'] }),
  i('kokosoel', 'Kokosöl', 'spices', 'ml', [892, 0, 0, 99.0], [200, 'ml', 299], { role: 'fat', syn: ['kokosfett', 'kokosnussöl', 'natives kokosöl', 'kokosoel', 'coconut oil'] }),
  i('balsamico', 'Balsamico-Essig', 'spices', 'ml', [95, 0.5, 19.0, 0], [500, 'ml', 199], { role: 'sauce', syn: ['balsamico', 'balsamicoessig', 'balsamico essig', 'aceto balsamico', 'balsamessig', 'dunkler balsamico', 'balsamic vinegar', 'balsamic'], bring: 'Balsamico', pantry: true }),
  i('weissweinessig', 'Weißweinessig', 'spices', 'ml', [20, 0, 0.6, 0], [500, 'ml', 129], { role: 'sauce', syn: ['weissweinessig', 'weinessig', 'essig', 'heller essig', 'branntweinessig', 'white wine vinegar', 'vinegar'], bring: 'Essig', pantry: true }),
  i('apfelessig', 'Apfelessig', 'spices', 'ml', [21, 0, 0.9, 0], [750, 'ml', 149], { role: 'sauce', syn: ['apfel-essig', 'apple cider vinegar', 'cider vinegar'], bring: 'Essig' }),

  // ───────────────────────────── Saucen & Würzmittel ─────────────────────────────
  i('sojasauce', 'Sojasauce', 'sauces', 'ml', [58, 8.0, 6.0, 0.1], [250, 'ml', 199], { role: 'sauce', syn: ['sojasoße', 'sojasosse', 'soja sauce', 'soja-sauce', 'shoyu', 'helle sojasauce', 'dunkle sojasauce', 'tamari', 'soy sauce'], tags: ['gluten', 'soy'], pantry: true }),
  i('senf', 'Senf', 'sauces', 'g', [90, 6.0, 5.5, 4.5], [250, 'g', 99], { role: 'sauce', syn: ['mittelscharfer senf', 'senf mittelscharf', 'dijonsenf', 'dijon senf', 'dijon-senf', 'scharfer senf', 'körniger senf', 'mustard', 'dijon mustard'], pantry: true }),
  i('ketchup', 'Ketchup', 'sauces', 'ml', [100, 1.2, 23.0, 0.1], [500, 'ml', 199], { role: 'sauce', syn: ['tomatenketchup', 'tomaten ketchup', 'catsup', 'tomato ketchup'], tags: ['added_sugar'] }),
  i('mayonnaise', 'Mayonnaise', 'sauces', 'g', [705, 1.0, 2.0, 77.0], [250, 'g', 149], { role: 'sauce', syn: ['mayo', 'majonäse', 'salatmayonnaise'], tags: ['egg', 'seed_oil'] }),
  i('pesto', 'Pesto (grün)', 'sauces', 'g', [480, 5.0, 6.0, 48.0], [190, 'g', 199], { role: 'sauce', syn: ['pesto', 'grünes pesto', 'pesto verde', 'pesto genovese', 'pesto alla genovese', 'basilikumpesto', 'basilikum pesto', 'basil pesto'], gpp: 190, tags: ['dairy', 'nuts', 'seed_oil', 'high_fodmap'] }),
  i('currypaste_rot', 'Rote Currypaste', 'sauces', 'g', [130, 2.5, 13.0, 6.0], [110, 'g', 199], { role: 'sauce', syn: ['currypaste', 'curry paste', 'rote curry paste', 'rote thai currypaste', 'thai currypaste', 'gelbe currypaste', 'grüne currypaste', 'red curry paste', 'thai curry paste'], tags: ['high_fodmap', 'spicy'] }),
  i('sambal_oelek', 'Sambal Oelek', 'sauces', 'g', [45, 1.2, 6.5, 1.0], [200, 'g', 149], { role: 'sauce', syn: ['sambal', 'sambal olek', 'chilipaste', 'chili paste', 'sriracha', 'scharfe chilisauce', 'hot sauce'], tags: ['spicy'] }),
  i('sweet_chili_sauce', 'Süße Chilisauce', 'sauces', 'ml', [198, 0.5, 48.0, 0.3], [250, 'ml', 179], { role: 'sauce', syn: ['sweet chili sauce', 'sweet chilli sauce', 'sweet-chili-sauce', 'süß-scharfe chilisauce', 'süße chilisoße', 'chilisauce süß'], tags: ['high_fodmap', 'added_sugar', 'spicy'] }),
  i('fischsauce', 'Fischsauce', 'sauces', 'ml', [38, 6.0, 3.5, 0.1], [200, 'ml', 249], { role: 'sauce', syn: ['fischsoße', 'fisch sauce', 'nam pla', 'fish sauce'], tags: ['fish'] }),
  i('tahini', 'Tahini (Sesammus)', 'sauces', 'g', [620, 20.0, 5.0, 56.0], [250, 'g', 349], { role: 'sauce', syn: ['tahini', 'tahin', 'tahina', 'sesammus', 'sesampaste', 'sesam mus'] }),
  i('gemuesebruehe', 'Gemüsebrühe', 'sauces', 'ml', [3, 0.1, 0.4, 0.1], [7000, 'ml', 229], { role: 'sauce', syn: ['brühe', 'gemüsefond', 'gemüsebouillon', 'bouillon', 'gemüsebrühe instant', 'instant gemüsebrühe', 'gemuesebruehe', 'vegetable stock', 'vegetable broth', 'stock', 'broth'], bring: 'Brühe', pantry: true }),
  i('huehnerbruehe', 'Hühnerbrühe', 'sauces', 'ml', [4, 0.3, 0.3, 0.2], [7000, 'ml', 249], { role: 'sauce', syn: ['hühnerbouillon', 'hühnerfond', 'geflügelbrühe', 'geflügelfond', 'chicken stock', 'chicken broth'], bring: 'Brühe', tags: ['meat', 'poultry'] }),
  i('rinderbruehe', 'Rinderbrühe', 'sauces', 'ml', [4, 0.4, 0.3, 0.2], [7000, 'ml', 249], { role: 'sauce', syn: ['rinderfond', 'rinderbouillon', 'fleischbrühe', 'beef stock', 'beef broth'], bring: 'Brühe', tags: ['meat', 'beef'] }),

  // ───────────────────────────── Backzutaten & Süßungsmittel ─────────────────────────────
  i('mehl', 'Mehl', 'baking', 'g', [348, 10.0, 72.0, 1.0], [1000, 'g', 89], { role: 'carb', syn: ['weizenmehl', 'weizenmehl type 405', 'mehl type 405', 'weizenmehl 405', 'weizenmehl type 550', 'mehl type 550', 'dinkelmehl', 'weißmehl', 'flour', 'all-purpose flour', 'plain flour', 'wheat flour'], tags: ['gluten', 'high_fodmap'], pantry: true }),
  i('vollkornmehl', 'Vollkornmehl', 'baking', 'g', [330, 12.0, 60.0, 2.0], [1000, 'g', 129], { role: 'carb', syn: ['weizenvollkornmehl', 'dinkelvollkornmehl', 'vollkorn mehl', 'whole wheat flour', 'wholemeal flour'], bring: 'Mehl', tags: ['gluten', 'high_fodmap', 'whole_grain'] }),
  i('speisestaerke', 'Speisestärke', 'baking', 'g', [346, 0.3, 86.0, 0.1], [400, 'g', 99], { role: 'other', syn: ['stärke', 'maisstärke', 'speisestaerke', 'kartoffelstärke', 'mondamin', 'cornstarch', 'corn starch', 'cornflour'] }),
  i('zucker', 'Zucker', 'baking', 'g', [400, 0, 100, 0], [1000, 'g', 119], { role: 'other', syn: ['weißer zucker', 'weisser zucker', 'haushaltszucker', 'kristallzucker', 'raffinade', 'feinster zucker', 'puderzucker', 'sugar', 'white sugar', 'granulated sugar', 'caster sugar'], tags: ['added_sugar'], pantry: true }),
  i('brauner_zucker', 'Brauner Zucker', 'baking', 'g', [390, 0, 97.0, 0], [500, 'g', 149], { role: 'other', syn: ['rohrzucker', 'rohrohrzucker', 'brown sugar', 'cane sugar'], bring: 'Zucker', tags: ['added_sugar'] }),
  i('vanillezucker', 'Vanillezucker', 'baking', 'g', [396, 0, 99.0, 0], [80, 'g', 99], { role: 'other', syn: ['vanillinzucker', 'vanille zucker', 'bourbon vanillezucker', 'vanilla sugar'], gpp: 8, tags: ['added_sugar'] }),
  i('honig', 'Honig', 'baking', 'g', [306, 0.4, 76.0, 0], [500, 'g', 399], { role: 'other', syn: ['blütenhonig', 'bienenhonig', 'flüssiger honig', 'akazienhonig', 'honey'], tags: ['animal', 'high_fodmap', 'added_sugar'], pantry: true }),
  // Per 100 ml (density ≈ 1.33 g/ml).
  i('ahornsirup', 'Ahornsirup', 'baking', 'ml', [350, 0, 88.0, 0], [250, 'ml', 449], { role: 'other', syn: ['ahorn sirup', 'ahorn-sirup', 'maple syrup'], tags: ['added_sugar'] }),
  i('backpulver', 'Backpulver', 'baking', 'g', [100, 0.1, 25.0, 0], [75, 'g', 49], { role: 'other', syn: ['backpulver päckchen', 'weinsteinbackpulver', 'baking powder'], gpp: 15 }),
  i('hefe', 'Trockenhefe', 'baking', 'g', [325, 40.0, 14.0, 7.0], [21, 'g', 79], { role: 'other', syn: ['hefe', 'trockenbackhefe', 'backhefe', 'yeast', 'dry yeast', 'instant yeast'], bring: 'Hefe', gpp: 7 }),
  i('kakao', 'Backkakao', 'baking', 'g', [350, 20.0, 11.0, 21.0], [250, 'g', 249], { role: 'other', syn: ['kakao', 'kakaopulver', 'ungesüßtes kakaopulver', 'cacao', 'cocoa', 'cocoa powder'], bring: 'Kakao' }),
  i('zartbitterschokolade', 'Zartbitterschokolade', 'baking', 'g', [540, 6.5, 45.0, 35.0], [100, 'g', 129], { role: 'other', syn: ['zartbitter schokolade', 'bitterschokolade', 'dunkle schokolade', 'schokolade', 'zartbitterkuvertüre', 'kuvertüre', 'schokodrops', 'schokotropfen', 'dark chocolate'], bring: 'Schokolade', gpp: 100, tags: ['added_sugar'] }),

  // ───────────────────────────── Nüsse, Kerne & Trockenfrüchte ─────────────────────────────
  i('mandeln', 'Mandeln', 'baking', 'g', [600, 22.0, 6.0, 52.0], [200, 'g', 249], { role: 'fat', syn: ['mandel', 'mandelkerne', 'ganze mandeln', 'gehackte mandeln', 'mandelblättchen', 'mandelstifte', 'gemahlene mandeln', 'mandeln gemahlen', 'almonds', 'almond'], tags: ['nuts'] }),
  i('walnuesse', 'Walnüsse', 'baking', 'g', [680, 15.0, 7.0, 65.0], [200, 'g', 299], { role: 'fat', syn: ['walnuss', 'walnusskerne', 'walnuß', 'walnüsse gehackt', 'gehackte walnüsse', 'baumnüsse', 'walnuts', 'walnut'], tags: ['nuts', 'anti_inflammatory'] }),
  i('cashewkerne', 'Cashewkerne', 'baking', 'g', [575, 18.0, 27.0, 43.0], [200, 'g', 299], { role: 'fat', syn: ['cashews', 'cashew', 'cashewnüsse', 'cashew kerne', 'cashewnuss', 'cashew nuts'], tags: ['nuts', 'high_fodmap'] }),
  i('haselnuesse', 'Haselnüsse', 'baking', 'g', [650, 14.0, 6.0, 62.0], [200, 'g', 279], { role: 'fat', syn: ['haselnuss', 'haselnusskerne', 'gemahlene haselnüsse', 'haselnüsse gemahlen', 'gehackte haselnüsse', 'hazelnuts', 'hazelnut'], tags: ['nuts'] }),
  i('pinienkerne', 'Pinienkerne', 'baking', 'g', [680, 14.0, 7.0, 66.0], [100, 'g', 399], { role: 'fat', syn: ['pinienkern', 'pinien kerne', 'pignoli', 'pine nuts'], tags: ['nuts'] }),
  i('erdnuesse', 'Erdnüsse', 'baking', 'g', [590, 25.5, 8.5, 49.0], [200, 'g', 149], { role: 'fat', syn: ['erdnuss', 'erdnusskerne', 'geröstete erdnüsse', 'gesalzene erdnüsse', 'ungesalzene erdnüsse', 'erdnüsse geröstet', 'peanuts', 'peanut'], tags: ['peanut'] }),
  i('erdnussbutter', 'Erdnussbutter', 'baking', 'g', [600, 25.0, 12.0, 50.0], [350, 'g', 279], { role: 'fat', syn: ['erdnussmus', 'erdnusscreme', 'erdnuss butter', 'erdnussbutter creamy', 'erdnussbutter crunchy', 'peanut butter'], tags: ['peanut'] }),
  i('sesam', 'Sesam', 'baking', 'g', [590, 18.0, 10.0, 50.5], [200, 'g', 199], { role: 'fat', syn: ['sesamsamen', 'sesamkörner', 'sesamsaat', 'weißer sesam', 'schwarzer sesam', 'gerösteter sesam', 'sesame', 'sesame seeds'] }),
  i('sonnenblumenkerne', 'Sonnenblumenkerne', 'baking', 'g', [590, 21.0, 12.0, 49.0], [250, 'g', 129], { role: 'fat', syn: ['sonnenblumenkern', 'sunflower seeds'] }),
  i('kuerbiskerne', 'Kürbiskerne', 'baking', 'g', [575, 30.0, 5.0, 47.0], [200, 'g', 249], { role: 'fat', syn: ['kürbiskern', 'kuerbiskerne', 'pumpkin seeds', 'pepitas'] }),
  i('leinsamen', 'Leinsamen', 'baking', 'g', [488, 22.0, 1.5, 37.0], [250, 'g', 99], { role: 'fat', syn: ['leinsaat', 'geschrotete leinsamen', 'leinsamen geschrotet', 'flaxseed', 'flax seeds', 'linseed'], tags: ['anti_inflammatory'] }),
  i('rosinen', 'Rosinen', 'baking', 'g', [310, 2.5, 68.0, 0.6], [250, 'g', 149], { role: 'fruit', syn: ['rosine', 'sultaninen', 'raisins'], tags: ['high_fodmap'] }),

  // ───────────────────────────── Getränke ─────────────────────────────
  i('weisswein', 'Weißwein', 'drinks', 'ml', [70, 0.1, 0.6, 0], [750, 'ml', 399], { role: 'other', syn: ['weisswein', 'trockener weißwein', 'weißwein trocken', 'trockener weisswein', 'white wine', 'dry white wine'], bring: 'Weisswein', tags: ['alcohol'] }),
  i('rotwein', 'Rotwein', 'drinks', 'ml', [78, 0.1, 2.4, 0], [750, 'ml', 449], { role: 'other', syn: ['trockener rotwein', 'rotwein trocken', 'red wine', 'dry red wine'], tags: ['alcohol'] }),
  i('bier', 'Bier', 'drinks', 'ml', [42, 0.5, 3.1, 0], [500, 'ml', 99], { role: 'other', syn: ['pils', 'pilsner', 'helles bier', 'helles', 'dunkles bier', 'schwarzbier', 'beer', 'lager'], gpp: 500, tags: ['gluten', 'alcohol'] }),
  i('haferdrink', 'Haferdrink', 'drinks', 'ml', [45, 0.8, 7.0, 1.5], [1000, 'ml', 149], { role: 'other', syn: ['hafermilch', 'hafer drink', 'pflanzendrink', 'pflanzenmilch', 'oat milk', 'oat drink'], tags: ['gluten', 'high_fodmap'] }),
];
