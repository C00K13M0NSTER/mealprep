import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { formatWeekRange } from '../../shared/dates';
import { Logo } from '../components/icons';
import { Button, Notice } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { isWeekStart } from '../lib/week';

const STATUS_LINES = [
  'Wir berücksichtigen eure Vorlieben …',
  'Wir schauen in eure Favoriten …',
  'Wir denken uns neue Gerichte für euch aus …',
  'Wir prüfen euer Budget …',
  'Wir sorgen für Abwechslung …',
  'Wir schreiben die Einkaufsliste …',
];
/** The loading screen stays at least this long so the status lines are readable. */
const MIN_DURATION_MS = 2400;

function KitchenScene() {
  return (
    <svg viewBox="0 0 240 200" className="h-52 w-60" role="img" aria-label="Ein dampfender Kochtopf">
      <ellipse cx="120" cy="178" rx="92" ry="10" fill="#0a2018" opacity="0.35" />
      {[92, 120, 148].map((x, index) => (
        <path
          key={x}
          d={`M${x} 70 q-8 -12 0 -24 q8 -12 0 -24`}
          fill="none"
          stroke="#c6eb5a"
          strokeWidth="5"
          strokeLinecap="round"
          className="animate-steam"
          style={{ animationDelay: `${index * 0.5}s` }}
        />
      ))}
      <g className="animate-wobble">
        <rect x="66" y="78" width="108" height="12" rx="6" fill="#eaf7c4" />
        <circle cx="120" cy="74" r="7" fill="#eaf7c4" />
      </g>
      <path d="M58 96h124v44a30 30 0 0 1-30 30H88a30 30 0 0 1-30-30z" fill="#c6eb5a" />
      <rect x="38" y="104" width="24" height="12" rx="6" fill="#afd93a" />
      <rect x="178" y="104" width="24" height="12" rx="6" fill="#afd93a" />
      <path d="M72 112h96" stroke="#afd93a" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

/** "Wir planen deine Woche" (CLAUDE.md §6.1 step 9): generates the plan and then opens it. */
export function PlanningPage() {
  const { weekStart } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [line, setLine] = useState(0);
  const started = useRef(false);

  const generate = useMutation({
    mutationFn: async (week: string) => {
      const [result] = await Promise.all([api.generatePlan(week), new Promise((resolve) => setTimeout(resolve, MIN_DURATION_MS))]);
      return result;
    },
    onSuccess: (result, week) => {
      queryClient.setQueryData(keys.plan(week), result);
      queryClient.invalidateQueries({ queryKey: ['shopping'] });
      queryClient.invalidateQueries({ queryKey: ['recipes'] });
      navigate(`/woche/${week}`, { replace: true, state: { notices: result.plan.notices } });
    },
  });
  const { mutate } = generate;

  useEffect(() => {
    // StrictMode mounts twice in development; plan only once.
    if (!isWeekStart(weekStart) || started.current) return;
    started.current = true;
    mutate(weekStart);
  }, [weekStart, mutate]);

  useEffect(() => {
    const timer = window.setInterval(() => setLine((current) => (current + 1) % STATUS_LINES.length), 1300);
    return () => window.clearInterval(timer);
  }, []);

  if (!isWeekStart(weekStart)) return <Navigate to="/woche" replace />;

  return (
    <main className="bg-forest-900 flex min-h-dvh flex-col items-center justify-center gap-6 px-6 py-10 text-center text-white">
      <Logo className="text-xl" />
      <KitchenScene />
      <div>
        <h1 className="text-3xl">Wir planen eure Woche</h1>
        <p className="text-forest-100 mt-1">{formatWeekRange(weekStart)}</p>
      </div>
      {generate.isError ? (
        <div className="flex w-full max-w-md flex-col gap-3">
          <Notice tone="error">{errorMessage(generate.error)}</Notice>
          <Button variant="primary" onClick={() => mutate(weekStart)}>
            Noch einmal versuchen
          </Button>
          <Button variant="ghost" className="text-white hover:bg-forest-800" onClick={() => navigate('/woche')}>
            Zurück
          </Button>
        </div>
      ) : (
        <p className="text-accent min-h-7 text-lg font-semibold" role="status" aria-live="polite">
          {STATUS_LINES[line]}
        </p>
      )}
    </main>
  );
}
