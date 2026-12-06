import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Logo } from '../../components/icons';
import { Button, Notice, PageLoader } from '../../components/ui';
import { errorMessage, keys } from '../../lib/api';
import { usePreferences } from '../../lib/preferences';
import { defaultPlanWeek } from '../../lib/week';
import type { SessionDto } from '../../../shared/types';
import {
  BudgetStep,
  DaysStep,
  DietStep,
  DislikesStep,
  EquipmentStep,
  GoalsStep,
  MixStep,
  STEP_STORAGE_KEY,
  StoresStep,
  type StepProps,
} from './steps';

const STEPS: { title: string; subtitle: string; Component: (props: StepProps) => React.ReactNode }[] = [
  { title: 'Wo kauft ihr ein?', subtitle: 'Wählt eure Märkte – einer davon ist euer Hauptmarkt.', Component: StoresStep },
  { title: 'Wie hoch ist euer Budget?', subtitle: 'Pro Woche, für alle geplanten Mahlzeiten.', Component: BudgetStep },
  { title: 'Wie ernährt ihr euch?', subtitle: 'Ernährungsweise, Allergien und was ihr nicht esst. Wir planen nach eurer Auswahl.', Component: DietStep },
  { title: 'Was ist euch wichtig?', subtitle: 'Wählt alles, was auf eure Woche passen soll.', Component: GoalsStep },
  { title: 'An welchen Tagen kocht ihr?', subtitle: 'Tippt die Tage an, an denen ihr kochen wollt.', Component: DaysStep },
  { title: 'Was steht in eurer Küche?', subtitle: 'Tippt die Geräte an, die ihr habt.', Component: EquipmentStep },
  { title: 'Was mögt ihr gar nicht?', subtitle: 'Pro Person einstellbar – diese Zutaten landen nicht im Plan.', Component: DislikesStep },
  { title: 'Favoriten & Entdecken', subtitle: 'Wie viel Bewährtes, wie viel Neues? Und was prägt euren Geschmack?', Component: MixStep },
];



/** Onboarding (CLAUDE.md §6.1): one step per screen, progress bar on top, big "Weiter" button below. */
export function OnboardingPage() {
  // A reload in the middle of the setup continues where it was.
  const [index, setIndexState] = useState(() => {
    const stored = Number(sessionStorage.getItem(STEP_STORAGE_KEY));
    return Number.isInteger(stored) && stored >= 0 && stored < STEPS.length ? stored : 0;
  });
  const setIndex = (next: number) => {
    sessionStorage.setItem(STEP_STORAGE_KEY, String(next));
    setIndexState(next);
  };
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const preferences = usePreferences();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // Run again from the profile: the household is set up already and may have a plan it wants to keep.
  const [again] = useState(() => queryClient.getQueryData<SessionDto>(keys.session)?.onboardingDone === true);

  if (!preferences.settings) return <PageLoader />;
  const step = STEPS[index]!;
  const isLast = index === STEPS.length - 1;
  const { settings } = preferences;
  const blocked = index === 4 && settings.cookDays.length === 0;

  const next = async () => {
    setFinishError(null);
    if (!isLast) {
      setIndex(index + 1);
      window.scrollTo({ top: 0 });
      return;
    }
    setFinishing(true);
    try {
      preferences.update({ onboardingDone: true });
      await preferences.flush();
      sessionStorage.removeItem(STEP_STORAGE_KEY);
      queryClient.setQueryData<SessionDto>(keys.session, (old) => (old ? { ...old, onboardingDone: true } : old));
      // The first run plans the week right away; a later run only changes the settings.
      navigate(again ? '/woche' : `/planen/${defaultPlanWeek()}`, { replace: true });
    } catch (error) {
      setFinishError(errorMessage(error));
      setFinishing(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto w-full max-w-3xl px-4 pt-5 sm:px-6">
        <div className="mb-4 flex items-center justify-between">
          <Logo className="text-forest-900 text-lg" />
          <span className="text-muted flex items-center gap-4 text-sm font-semibold">
            Schritt {index + 1} von {STEPS.length}
            {again ? (
              <Link to="/profil" className="text-forest-800 inline-flex min-h-11 items-center underline underline-offset-2">
                Schließen
              </Link>
            ) : null}
          </span>
        </div>
        <div
          className="bg-forest-100 h-2 overflow-hidden rounded-full"
          role="progressbar"
          aria-label="Fortschritt der Einrichtung"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={index + 1}
        >
          <div
            className="bg-forest-800 h-full rounded-full transition-[width] duration-300"
            style={{ width: `${((index + 1) / STEPS.length) * 100}%` }}
          />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-8 pb-36 sm:px-6" key={index}>
        <div className="animate-fade-up">
          <h1 className="text-3xl sm:text-4xl">{step.title}</h1>
          <p className="text-muted mt-2 mb-8 text-lg">{step.subtitle}</p>
          <step.Component settings={settings} update={preferences.update} setMembers={preferences.setMembers} />
        </div>
      </main>

      <footer className="safe-bottom from-cream via-cream fixed inset-x-0 bottom-0 bg-gradient-to-t to-transparent px-4 pt-8 sm:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 pb-3">
          {finishError ? <Notice tone="error">{finishError}</Notice> : null}
          <div className="flex gap-3">
            {index > 0 ? (
              <Button size="lg" variant="secondary" icon="chevronLeft" onClick={() => setIndex(index - 1)} disabled={finishing}>
                Zurück
              </Button>
            ) : null}
            <Button size="lg" variant="primary" block onClick={next} loading={finishing} disabled={blocked}>
              {isLast ? (again ? 'Fertig' : 'Woche planen') : 'Weiter'}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
