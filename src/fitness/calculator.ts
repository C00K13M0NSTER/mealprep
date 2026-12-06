import { ACTIVITY_LEVELS } from '../shared/domain';
import type { FitnessProfile } from '../shared/schemas';

/** Daily targets of one person. Energy in kcal, macros in grams. */
export interface FitnessTargets {
  /** Basal metabolic rate (Mifflin-St Jeor). */
  bmr: number;
  /** Total daily energy expenditure: basal rate × activity. */
  tdee: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** What we would suggest when the person does not choose a protein amount. */
  recommendedProteinG: number;
  /** Chosen protein per kilogram of body weight. */
  proteinPerKg: number;
  bmi: number;
  /** Expected change per week in kg (negative = losing), from the energy balance. */
  weeklyChangeKg: number;
  /** German remarks: where a target was corrected and why. */
  notes: string[];
}

const KCAL_PER_KG_BODY_FAT = 7700;
/** Energy targets below these are not sensible without medical supervision. */
const MIN_KCAL = { male: 1500, female: 1200 } as const;
const BALANCE: Record<FitnessProfile['goal'], Record<FitnessProfile['pace'], number>> = {
  lose: { slow: -0.1, normal: -0.18, fast: -0.25 },
  maintain: { slow: 0, normal: 0, fast: 0 },
  gain: { slow: 0.05, normal: 0.1, fast: 0.15 },
};
/** Recommended protein per kg: more in a deficit, to keep muscle. */
const PROTEIN_PER_KG: Record<FitnessProfile['goal'], number> = { lose: 2.0, maintain: 1.6, gain: 1.8 };
const FAT_PER_KG = 0.8;
const MIN_FAT_PER_KG = 0.6;
const MIN_CARBS_G = 50;

const round5 = (value: number) => Math.round(value / 5) * 5;
const round10 = (value: number) => Math.round(value / 10) * 10;

/**
 * Weight the macros are scaled by. With a lot of body fat the full weight would
 * overstate the need, so it is capped at the weight for a BMI of 27.
 */
function referenceWeight(profile: FitnessProfile): number {
  const meters = profile.heightCm / 100;
  return Math.min(profile.weightKg, 27 * meters * meters);
}

export function calculateTargets(profile: FitnessProfile): FitnessTargets {
  const notes: string[] = [];
  const meters = profile.heightCm / 100;
  const bmi = profile.weightKg / (meters * meters);
  const bmr = 10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age + (profile.sex === 'male' ? 5 : -161);
  const factor = ACTIVITY_LEVELS.find((level) => level.key === profile.activity)?.factor ?? 1.2;
  const tdee = bmr * factor;

  let kcal = tdee * (1 + BALANCE[profile.goal][profile.pace]);
  if (profile.goal === 'lose' && bmi < 18.5) {
    kcal = tdee;
    notes.push('Dein Gewicht liegt schon im unteren Bereich – deshalb planen wir kein Kaloriendefizit.');
  }
  const floor = Math.max(MIN_KCAL[profile.sex], bmr);
  if (profile.goal === 'lose' && kcal < floor) {
    kcal = Math.min(floor, tdee);
    notes.push('Das Ziel liegt nicht unter deinem Grundumsatz – weniger zu essen ist auf Dauer nicht sinnvoll.');
  }
  kcal = round10(kcal);

  const reference = referenceWeight(profile);
  const recommendedProteinG = round5(PROTEIN_PER_KG[profile.goal] * reference);
  const proteinG = profile.proteinTargetG ?? recommendedProteinG;
  const proteinPerKg = proteinG / profile.weightKg;
  if (proteinPerKg > 2.5) {
    notes.push('Mehr als etwa 2,5 g Eiweiß pro kg Körpergewicht bringen nach heutigem Wissen keinen zusätzlichen Nutzen.');
  }

  let fatG = Math.max(Math.round(FAT_PER_KG * reference), Math.round((kcal * 0.2) / 9));
  let carbsG = (kcal - proteinG * 4 - fatG * 9) / 4;
  if (carbsG < MIN_CARBS_G) {
    // So much protein that little is left: take from the fat first, down to what the body needs.
    const minFat = Math.round(MIN_FAT_PER_KG * reference);
    fatG = Math.max(minFat, Math.min(fatG, Math.floor((kcal - proteinG * 4 - MIN_CARBS_G * 4) / 9)));
    carbsG = (kcal - proteinG * 4 - fatG * 9) / 4;
  }
  if (carbsG < 0) {
    carbsG = 0;
    notes.push('So viel Eiweiß passt nicht in dein Kalorienziel – wähle weniger Eiweiß oder ein sanfteres Tempo.');
  }

  return {
    bmr: Math.round(bmr),
    tdee: round10(tdee),
    kcal,
    proteinG,
    carbsG: Math.round(carbsG),
    fatG,
    recommendedProteinG,
    proteinPerKg: Math.round(proteinPerKg * 10) / 10,
    bmi: Math.round(bmi * 10) / 10,
    // + 0 turns a rounded -0 into 0.
    weeklyChangeKg: Math.round((((kcal - tdee) * 7) / KCAL_PER_KG_BODY_FAT) * 100) / 100 + 0,
    notes,
  };
}
