import { SOURCES } from '../shared/domain';
import type { PlannerRecipe, PlannerSettings, ScoreBreakdown } from './types';

/** Short, human readable answer to "Warum dieses Gericht?" (CLAUDE.md §7.6). */
export function buildReason(recipe: PlannerRecipe, score: ScoreBreakdown, settings: PlannerSettings): string {
  const parts: string[] = [];
  const sourceShort = SOURCES.find((s) => s.key === recipe.source)?.short;
  const from = sourceShort && !['own', 'web', 'generated'].includes(recipe.source) ? ` von ${sourceShort}` : '';

  if (recipe.status === 'suggested') {
    parts.push(score.tasteMatch ? `Neu für euch – passt zu eurer Vorliebe für ${score.tasteMatch}` : 'Neu für euch');
  } else if (recipe.favorite) {
    parts.push(`Euer Favorit${from}`);
  } else if ((recipe.rating ?? 0) > 0) {
    parts.push(`Kam bei euch gut an${from ? ` (${sourceShort})` : ''}`);
  } else {
    parts.push(`Aus eurer Sammlung${from}`);
  }

  const first = score.sharedIngredients[0];
  if (first) {
    const rest = score.sharedIngredients.length - 1;
    const more = rest > 0 ? ` und ${rest} weitere Zutat${rest === 1 ? '' : 'en'}` : '';
    parts.push(`nutzt ${first}${more} mit`);
  }

  const goals = settings.goals;
  const extras: string[] = [];
  if (goals.includes('more_protein') && (recipe.proteinG ?? 0) >= 30) extras.push('proteinreich');
  if (goals.includes('quick') && recipe.totalMin <= 25) extras.push(`in ${recipe.totalMin} Min fertig`);
  if (goals.includes('meal_prep') && recipe.mealPrepFriendly) extras.push('gut zum Vorkochen');
  if (goals.includes('low_carb') && recipe.carbsG !== null && recipe.carbsG <= 25) extras.push('wenig Kohlenhydrate');
  if (goals.includes('low_calorie') && recipe.kcal !== null && recipe.kcal <= 450) extras.push('kalorienarm');
  if (settings.kidFriendly && recipe.kidFriendly) extras.push('kinderfreundlich');
  if (score.season > 0.3) extras.push('mit Saisonzutaten');
  parts.push(...extras.slice(0, 2));

  return `${parts.slice(0, 3).join(', ')}.`;
}
