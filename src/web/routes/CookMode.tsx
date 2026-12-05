import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { RecipeDetailDto, RecipeIngredientDto } from '../../shared/types';
import { formatAmount } from '../../shared/units';
import { Icon } from '../components/icons';
import { Notice, Spinner, Stepper, cx } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';

const formatServings = (value: number) => value.toLocaleString('de-DE');

const scaledAmount = (ingredient: RecipeIngredientDto, factor: number) =>
  formatAmount(ingredient.qty === null ? null : ingredient.qty * factor, ingredient.unit);

function parseServings(raw: string | null, fallback: number): number {
  if (!raw) return fallback;
  const value = Number(raw.replace(',', '.'));
  return Number.isFinite(value) && value >= 1 && value <= 24 ? Math.round(value * 2) / 2 : fallback;
}

/** "04:59" or "1:04:59"; rounds up so the display reaches 00:00 exactly when the time is over. */
function formatClock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return total >= 3600 ? `${Math.floor(total / 3600)}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

// ------------------------------------------------------------------ wake lock
/** Keeps the display awake while mounted. Returns whether the lock is currently held. */
function useWakeLock(): boolean {
  const [active, setActive] = useState(false);

  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    let requesting = false;
    let disposed = false;
    const onRelease = () => setActive(false);

    const request = async () => {
      if (requesting || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
      requesting = true;
      try {
        const lock = await navigator.wakeLock?.request('screen');
        if (!lock) return;
        if (disposed) {
          await lock.release();
          return;
        }
        sentinel = lock;
        lock.addEventListener('release', onRelease);
        setActive(true);
      } catch {
        // Not supported, not allowed or battery saver: cooking works without it.
      } finally {
        requesting = false;
      }
    };
    // The browser drops the lock whenever the page is hidden, so ask again once it is back.
    const onVisibilityChange = () => void request();

    void request();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sentinel?.removeEventListener('release', onRelease);
      sentinel?.release().catch(() => undefined);
    };
  }, []);

  return active;
}

// ------------------------------------------------------------------ timers
interface TimerState {
  /** Timestamp at which a running timer reaches zero; null while it is not running. */
  endsAt: number | null;
  /** Time left while the timer is paused. */
  remainingMs: number;
  finished: boolean;
}

type TimerStatus = 'idle' | 'running' | 'paused' | 'finished';

/**
 * Countdown timers per step. A running timer only stores its end timestamp, so it stays correct
 * when intervals are throttled or the tablet sleeps, and it keeps running on other steps.
 */
function useStepTimers() {
  const [timers, setTimers] = useState<Record<string, TimerState>>({});
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const running = Object.entries(timers).filter(([, timer]) => timer.endsAt !== null);
    if (!running.length) return;
    const alerted = new Set<string>();
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const expired = running
        .filter(([id, timer]) => timer.endsAt !== null && timer.endsAt <= current && !alerted.has(id))
        .map(([id]) => id);
      if (!expired.length) return;
      for (const id of expired) alerted.add(id);
      navigator.vibrate?.([300, 150, 300]);
      setTimers((previous) => {
        const next = { ...previous };
        for (const id of expired) next[id] = { endsAt: null, remainingMs: 0, finished: true };
        return next;
      });
    };
    const handle = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(handle);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [timers]);

  return {
    status(id: string): TimerStatus {
      const timer = timers[id];
      if (!timer) return 'idle';
      if (timer.finished) return 'finished';
      return timer.endsAt !== null ? 'running' : 'paused';
    },
    remainingMs(id: string, durationMs: number): number {
      const timer = timers[id];
      if (!timer) return durationMs;
      return timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : timer.remainingMs;
    },
    start(id: string, durationMs: number) {
      const current = Date.now();
      setNow(current);
      setTimers((previous) => {
        const timer = previous[id];
        if (timer && timer.endsAt !== null) return previous;
        const remainingMs = timer && !timer.finished ? timer.remainingMs : durationMs;
        return { ...previous, [id]: { endsAt: current + remainingMs, remainingMs, finished: false } };
      });
    },
    pause(id: string) {
      const current = Date.now();
      setTimers((previous) => {
        const timer = previous[id];
        if (!timer || timer.endsAt === null) return previous;
        return { ...previous, [id]: { endsAt: null, remainingMs: Math.max(0, timer.endsAt - current), finished: false } };
      });
    },
    reset(id: string) {
      setTimers((previous) => {
        if (!(id in previous)) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      });
    },
  };
}

// ------------------------------------------------------------------ page
const TIMER_BUTTON =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-5 text-lg font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40';

export function CookModePage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const recipe = useQuery({ queryKey: keys.recipe(id), queryFn: () => api.recipe(id) });
  const wakeLockActive = useWakeLock();

  if (recipe.data) {
    return (
      <CookModeView
        key={recipe.data.id}
        recipe={recipe.data}
        initialServings={parseServings(params.get('portionen'), recipe.data.servings)}
        wakeLockActive={wakeLockActive}
      />
    );
  }
  return (
    <main className="bg-forest-950 flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-white [&_:focus-visible]:outline-accent">
      {recipe.isPending ? (
        <div role="status" className="flex flex-col items-center gap-3 text-lg">
          <Spinner size={36} />
          Rezept wird geladen …
        </div>
      ) : (
        <>
          <Notice tone="error">{errorMessage(recipe.error)}</Notice>
          <Link
            to={id ? `/rezepte/${id}` : '/rezepte'}
            replace
            className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-white/40 px-5 font-bold hover:bg-white/10"
          >
            <Icon name="chevronLeft" size={18} />
            Zurück zum Rezept
          </Link>
        </>
      )}
    </main>
  );
}

function CookModeView({
  recipe,
  initialServings,
  wakeLockActive,
}: {
  recipe: RecipeDetailDto;
  initialServings: number;
  wakeLockActive: boolean;
}) {
  const navigate = useNavigate();
  const drawerId = useId();
  const timers = useStepTimers();
  const [index, setIndex] = useState(0);
  const [servings, setServings] = useState(initialServings);
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());

  const steps = [...recipe.steps].sort((a, b) => a.position - b.position);
  const total = steps.length;
  const current = Math.min(index, Math.max(0, total - 1));
  const step = steps[current];
  const isLast = current >= total - 1;
  const factor = servings / recipe.servings;
  const recipeUrl = `/rezepte/${recipe.id}`;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      const typing =
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLInputElement && target.type !== 'checkbox');
      if (typing) return;
      if (event.key === 'ArrowRight') setIndex((value) => Math.min(value + 1, Math.max(0, total - 1)));
      else if (event.key === 'ArrowLeft') setIndex((value) => Math.max(Math.min(value, total - 1) - 1, 0));
      else if (event.key === 'Escape') setIngredientsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [total]);

  const toggleTicked = (id: string) =>
    setTicked((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const timedSteps = steps
    .map((entry, stepIndex) => ({ id: entry.id, stepIndex, durationMs: (entry.timerSec ?? 0) * 1000, status: timers.status(entry.id) }))
    .filter((entry) => entry.durationMs > 0);
  const finishedTimers = timedSteps.filter((entry) => entry.status === 'finished');
  const otherActiveTimers = timedSteps.filter(
    (entry) => entry.stepIndex !== current && (entry.status === 'running' || entry.status === 'paused'),
  );

  const stepDurationMs = (step?.timerSec ?? 0) * 1000;
  const stepStatus = step ? timers.status(step.id) : 'idle';

  return (
    <div className="bg-forest-950 flex h-dvh flex-col text-white [&_:focus-visible]:outline-accent">
      <header className="flex items-center gap-3 px-4 pt-3 sm:px-6">
        <Link
          to={recipeUrl}
          replace
          aria-label="Kochmodus schließen"
          title="Kochmodus schließen"
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
        >
          <Icon name="x" size={24} />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg sm:text-xl">{recipe.title}</h1>
          <p className="text-forest-200 text-sm sm:text-base">
            {total ? `Schritt ${current + 1} von ${total}` : 'Keine Schritte'}
            {wakeLockActive ? <span className="whitespace-nowrap"> · Display bleibt an</span> : null}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={ingredientsOpen}
          aria-controls={drawerId}
          onClick={() => setIngredientsOpen((open) => !open)}
          className={cx(
            'inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full border-2 px-4 text-lg font-bold transition-colors',
            ingredientsOpen ? 'text-forest-950 border-white bg-white' : 'border-white/40 hover:bg-white/10',
          )}
        >
          <Icon name={ingredientsOpen ? 'x' : 'book'} size={18} />
          Zutaten
        </button>
      </header>

      {total ? (
        <div
          role="progressbar"
          aria-label="Fortschritt"
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={current + 1}
          aria-valuetext={`Schritt ${current + 1} von ${total}`}
          className="mx-4 mt-3 h-2 shrink-0 overflow-hidden rounded-full bg-white/15 sm:mx-6"
        >
          <div className="bg-accent h-full rounded-full transition-[width] duration-300" style={{ width: `${((current + 1) / total) * 100}%` }} />
        </div>
      ) : null}

      {/* Always mounted so screen readers announce a finished timer immediately. */}
      <div aria-live="assertive" aria-atomic="true" className="px-4 sm:px-6">
        {finishedTimers.map((timer) => (
          <div
            key={timer.id}
            className="bg-accent text-forest-950 animate-fade-up mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-4 py-3"
          >
            <Icon name="alert" size={30} className="animate-wobble shrink-0" />
            <p className="min-w-0 flex-1 text-xl leading-tight font-extrabold sm:text-2xl">
              Zeit abgelaufen!
              <span className="block text-base font-semibold">Timer von Schritt {timer.stepIndex + 1}</span>
            </p>
            <div className="flex gap-2">
              {timer.stepIndex !== current ? (
                <button type="button" onClick={() => setIndex(timer.stepIndex)} className={cx(TIMER_BUTTON, 'border-forest-950 border-2')}>
                  Zum Schritt
                </button>
              ) : null}
              <button type="button" onClick={() => timers.reset(timer.id)} className={cx(TIMER_BUTTON, 'bg-forest-950 text-white')}>
                OK
              </button>
            </div>
          </div>
        ))}
      </div>

      {otherActiveTimers.length ? (
        <ul aria-label="Timer anderer Schritte" className="mt-3 flex flex-wrap gap-2 px-4 sm:px-6">
          {otherActiveTimers.map((timer) => (
            <li key={timer.id}>
              <button
                type="button"
                onClick={() => setIndex(timer.stepIndex)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/10 px-4 font-semibold tabular-nums hover:bg-white/20"
              >
                <Icon name="clock" size={16} />
                Schritt {timer.stepIndex + 1} · {formatClock(timers.remainingMs(timer.id, timer.durationMs))}
                {timer.status === 'paused' ? ' (pausiert)' : ''}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="relative mt-2 flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-3xl">
            {step ? (
              <>
                <div aria-live="polite">
                  <h2 className="text-accent text-sm font-bold tracking-wider uppercase sm:text-base">Schritt {current + 1}</h2>
                  <p className="mt-3 text-2xl leading-snug font-medium whitespace-pre-line md:text-[2rem] lg:text-4xl lg:leading-tight">
                    {step.text}
                  </p>
                </div>

                {stepDurationMs > 0 ? (
                  <section
                    aria-label="Timer für diesen Schritt"
                    className={cx(
                      'mt-8 flex flex-wrap items-center gap-x-6 gap-y-4 rounded-3xl border-2 p-5',
                      stepStatus === 'finished' ? 'border-accent bg-white/10' : 'border-transparent bg-white/10',
                    )}
                  >
                    <div>
                      <div role="timer" aria-label="Verbleibende Zeit" className="text-5xl font-extrabold tabular-nums sm:text-6xl">
                        {formatClock(timers.remainingMs(step.id, stepDurationMs))}
                      </div>
                      <p className={cx('mt-1 font-semibold', stepStatus === 'finished' ? 'text-accent' : 'text-forest-200')}>
                        {stepStatus === 'running'
                          ? 'Timer läuft'
                          : stepStatus === 'paused'
                            ? 'Pausiert'
                            : stepStatus === 'finished'
                              ? 'Zeit abgelaufen!'
                              : 'Timer bereit'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {stepStatus === 'running' ? (
                        <button type="button" onClick={() => timers.pause(step.id)} className={cx(TIMER_BUTTON, 'text-forest-950 bg-white')}>
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => timers.start(step.id, stepDurationMs)}
                          className={cx(TIMER_BUTTON, 'bg-accent text-forest-950 hover:bg-accent-strong')}
                        >
                          <Icon name="play" size={18} />
                          Start
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={stepStatus === 'idle'}
                        onClick={() => timers.reset(step.id)}
                        className={cx(TIMER_BUTTON, 'border-2 border-white/40 hover:bg-white/10')}
                      >
                        <Icon name="refresh" size={18} />
                        Zurücksetzen
                      </button>
                    </div>
                  </section>
                ) : null}
              </>
            ) : (
              <p className="text-2xl leading-snug md:text-[2rem]">
                Für dieses Rezept sind noch keine Schritte hinterlegt. Die Zutaten findest du oben rechts.
              </p>
            )}
          </div>
        </main>

        <aside
          id={drawerId}
          hidden={!ingredientsOpen}
          aria-label="Zutaten"
          className="bg-forest-900 absolute inset-0 z-10 overflow-y-auto p-5 lg:static lg:w-[26rem] lg:shrink-0 lg:rounded-tl-3xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl">Zutaten</h2>
            <Stepper label="Portionen" value={servings} onChange={setServings} min={1} max={24} step={0.5} format={formatServings} />
          </div>
          <p className="text-forest-200 mt-1">
            Für {formatServings(servings)} {servings === 1 ? 'Portion' : 'Portionen'} · {ticked.size} von {recipe.ingredients.length}{' '}
            abgehakt
          </p>
          {recipe.ingredients.length ? (
            <ul className="mt-4 grid gap-1">
              {recipe.ingredients.map((ingredient) => {
                const done = ticked.has(ingredient.id);
                const amount = scaledAmount(ingredient, factor);
                return (
                  <li key={ingredient.id}>
                    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-white/5">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleTicked(ingredient.id)}
                        className="accent-accent h-6 w-6 shrink-0"
                      />
                      <span className={cx('text-lg leading-snug', done && 'line-through opacity-60')}>
                        {amount ? <strong>{amount} </strong> : null}
                        {ingredient.rawText || ingredient.name}
                        {ingredient.optional ? ' (optional)' : ''}
                        {ingredient.note ? <span className="text-forest-200 block text-base">{ingredient.note}</span> : null}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 text-lg">Für dieses Rezept sind keine Zutaten hinterlegt.</p>
          )}
        </aside>
      </div>

      <footer className="safe-bottom shrink-0 border-t border-white/10 px-4 pt-3 sm:px-6">
        <div className="mx-auto flex max-w-3xl gap-3">
          <button
            type="button"
            disabled={current === 0}
            onClick={() => setIndex(current - 1)}
            className="inline-flex min-h-16 flex-1 items-center justify-center gap-2 rounded-2xl border-2 border-white/40 text-xl font-bold transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="chevronLeft" size={24} />
            Zurück
          </button>
          <button
            type="button"
            onClick={() => (isLast ? navigate(recipeUrl, { replace: true }) : setIndex(current + 1))}
            className="bg-accent text-forest-950 hover:bg-accent-strong inline-flex min-h-16 flex-[2] items-center justify-center gap-2 rounded-2xl text-xl font-extrabold transition-colors"
          >
            {isLast ? <Icon name="check" size={24} /> : null}
            {isLast ? 'Fertig' : 'Weiter'}
            {isLast ? null : <Icon name="chevronRight" size={24} />}
          </button>
        </div>
      </footer>
    </div>
  );
}
