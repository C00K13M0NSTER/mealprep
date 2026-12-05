import {
  ALLERGIES,
  COMMON_DISLIKES,
  DIETS,
  EQUIPMENT,
  GOALS,
  RESTRICTIONS,
  SOURCES,
  labelOf,
  type AllergyKey,
} from '../shared/domain';
import { describeTaste } from './tasteProfile';
import type { SuggestionContext } from './types';

const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

export const SUGGESTION_SYSTEM_PROMPT = [
  'Du bist ein erfahrener Rezeptentwickler für eine deutsche Familie und entwirfst NEUE, alltagstaugliche Gerichte.',
  'Du antwortest ausschließlich mit gültigem JSON, ohne Erklärungen und ohne Markdown.',
  'Du verwendest nur Zutaten aus der mitgelieferten Zutatenliste und gibst deren id exakt an.',
  'Du kopierst keine bestehenden Rezepte aus Büchern, Apps oder von Creators – die Beispiele zeigen nur den Stil.',
].join(' ');

function dislikeLabels(ctx: SuggestionContext): string[] {
  const labels = new Set<string>();
  for (const member of ctx.members) {
    for (const key of member.dislikes) {
      const common = COMMON_DISLIKES.find((d) => d.key === key);
      if (common) {
        labels.add(common.label);
        continue;
      }
      const [kind, ...rest] = key.split(':');
      const value = rest.join(':');
      if (kind === 'ing') labels.add(ctx.deps.catalog.get(value)?.name ?? value);
      else if (value) labels.add(value);
    }
  }
  return [...labels];
}

/** Builds the generation prompt (CLAUDE.md §6a.2). */
export function buildSuggestionPrompt(ctx: SuggestionContext, feedback: string[] = []): { system: string; prompt: string } {
  const s = ctx.settings;
  const allergies = new Set<AllergyKey>(s.allergies);
  for (const m of ctx.members) for (const a of m.allergies) allergies.add(a);

  const hard: string[] = [`Ernährungsform: ${labelOf(DIETS, s.diet)}`];
  if (s.restrictions.length) hard.push(`Einschränkungen: ${s.restrictions.map((r) => labelOf(RESTRICTIONS, r)).join(', ')}`);
  if (allergies.size) hard.push(`Allergien (strikt!): ${[...allergies].map((a) => labelOf(ALLERGIES, a)).join(', ')}`);
  const dislikes = dislikeLabels(ctx);
  if (dislikes.length) hard.push(`Niemals verwenden: ${dislikes.join(', ')}`);
  hard.push(`Vorhandene Geräte (nur diese): ${s.equipment.map((e) => labelOf(EQUIPMENT, e)).join(', ') || 'Herd'}`);
  if (ctx.maxTimeMin !== null) hard.push(`Gesamtzeit höchstens ${ctx.maxTimeMin} Minuten`);
  if (s.kidFriendly) hard.push('Kinderfreundlich: mild gewürzt, vertraute Zutaten');

  const soft: string[] = [];
  if (s.goals.length) soft.push(`Ziele: ${s.goals.map((g) => labelOf(GOALS, g)).join(', ')}`);
  if (s.macroTargets) {
    soft.push(
      `Makro-Ziel: ${s.macroTargets.proteinPct} % Eiweiß, ${s.macroTargets.carbsPct} % Kohlenhydrate, ${s.macroTargets.fatPct} % Fett`,
    );
  }
  if (ctx.budgetPerServingCents !== null) {
    soft.push(`Budget: möglichst unter ${(ctx.budgetPerServingCents / 100).toFixed(2).replace('.', ',')} € pro Portion`);
  }
  soft.push(`Saison: ${MONTHS[ctx.month - 1] ?? ''} – bevorzuge Gemüse, das jetzt Saison hat`);
  if (s.inspiredBy.sources.length) {
    soft.push(`Stil-Vorbilder: ${s.inspiredBy.sources.map((k) => SOURCES.find((x) => x.key === k)?.short ?? k).join(', ')}`);
  }

  const taste = describeTaste(ctx.taste, ctx.freeTextLikes);
  const examples = ctx.examples
    .slice(0, 5)
    .map((e) => `- ${e.title} (${e.totalMin} Min; ${e.ingredients.slice(0, 8).join(', ')})`)
    .join('\n');
  const catalog = ctx.catalog.map((c) => `${c.id}=${c.name} [${c.defaultUnit}]`).join('; ');

  const sections = [
    `Entwirf ${ctx.count} neue Gerichte für ${ctx.members.length || 2} Personen (Rezeptmengen für 4 Portionen).`,
    `HARTE VORGABEN (ein Verstoß macht das Gericht unbrauchbar):\n- ${hard.join('\n- ')}`,
    `WÜNSCHE:\n- ${soft.join('\n- ')}`,
  ];
  if (ctx.wish) sections.push(`AKTUELLER WUNSCH (hat Vorrang vor den Wünschen oben): ${ctx.wish}`);
  if (taste) sections.push(`GESCHMACKSPROFIL DES HAUSHALTS:\n${taste}`);
  if (examples) sections.push(`LIEBLINGSGERICHTE ALS STIL-BEISPIELE (nicht kopieren, nur Stil treffen):\n${examples}`);
  if (ctx.plannedTitles.length) {
    sections.push(
      `BEREITS GEPLANT DIESE WOCHE (sorge für Abwechslung, nutze aber gern angebrochene Zutaten mit):\n- ${ctx.plannedTitles.join('\n- ')}`,
    );
  }
  if (ctx.existingTitles.length) {
    sections.push(`DIESE GERICHTE GIBT ES SCHON (keine Dubletten):\n${ctx.existingTitles.slice(0, 60).join('; ')}`);
  }
  if (feedback.length) {
    sections.push(`DEIN LETZTER VERSUCH WURDE ABGELEHNT. Korrigiere diese Fehler:\n- ${feedback.join('\n- ')}`);
  }
  sections.push(`ZUTATENLISTE (id=Name [Basiseinheit]) – nur diese ids sind erlaubt:\n${catalog}`);
  sections.push(
    [
      'ANTWORTFORMAT – genau dieses JSON:',
      '{"recipes":[{',
      '"title":"…","description":"ein kurzer Satz","servings":4,"prepMin":10,"cookMin":20,',
      '"cuisine":"german|italian|asian|mexican|mediterranean|oriental|indian|american|other",',
      '"tags":["Schnell","Proteinreich"],"equipment":["stove"],"mealPrepFriendly":true,"keepsDays":3,"kidFriendly":true,',
      '"ingredients":[{"ingredientId":"<id aus der Liste>","name":"<Name>","qty":500,"unit":"g|ml|stk|el|tl|prise|bund|dose|zehe"}],',
      '"steps":["Schritt 1 …","Schritt 2 …"],',
      '"inspiredBy":["Titel eines Stil-Beispiels, falls passend"]',
      '}]}',
      'equipment nur aus: stove, oven, airfryer, microwave, thermomix, slow_cooker, grill, blender.',
      'Jede Zutat braucht eine Menge. 4-7 klare Schritte auf Deutsch. Keine Nährwerte angeben – die berechnen wir selbst.',
    ].join('\n'),
  );

  return { system: SUGGESTION_SYSTEM_PROMPT, prompt: sections.join('\n\n') };
}
