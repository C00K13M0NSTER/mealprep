import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Layout } from './components/Layout';
import { PageLoader } from './components/ui';
import { ApiError, api, keys, SESSION_CACHE_KEY, UNAUTHORIZED_EVENT } from './lib/api';
import { rememberReturnTo } from './lib/returnTo';
import type { SessionDto } from '../shared/types';
import { CookModePage } from './routes/CookMode';
import { LoginPage } from './routes/Login';
import { RecipeDetailPage } from './routes/RecipeDetail';
import { RecipesPage } from './routes/Recipes';
import { ShoppingPage } from './routes/Shopping';
import { WeekPage } from './routes/Week';

// Pages that are not needed for offline reading are loaded on demand.
const FitnessPage = lazy(() => import('./routes/Fitness').then((m) => ({ default: m.FitnessPage })));
const ImportPage = lazy(() => import('./routes/Import').then((m) => ({ default: m.ImportPage })));
const NutritionPage = lazy(() => import('./routes/Nutrition').then((m) => ({ default: m.NutritionPage })));
const OnboardingPage = lazy(() => import('./routes/onboarding/Onboarding').then((m) => ({ default: m.OnboardingPage })));
const PantryPage = lazy(() => import('./routes/Pantry').then((m) => ({ default: m.PantryPage })));
const PlanningPage = lazy(() => import('./routes/Planning').then((m) => ({ default: m.PlanningPage })));
const PrepSessionPage = lazy(() => import('./routes/PrepSession').then((m) => ({ default: m.PrepSessionPage })));
const RecipeFormPage = lazy(() => import('./routes/RecipeForm').then((m) => ({ default: m.RecipeFormPage })));
const SettingsPage = lazy(() => import('./routes/Settings').then((m) => ({ default: m.SettingsPage })));

function readCachedSession(): SessionDto | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_CACHE_KEY) ?? 'null') as SessionDto | null;
  } catch {
    return null;
  }
}

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: keys.session, queryFn: api.session, retry: false, staleTime: 5 * 60_000 });

  // Remember who is logged in (no secrets: household name and id), so the app can open
  // offline and show the plan and recipes the service worker has cached.
  useEffect(() => {
    if (session.data) localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(session.data));
    else if (session.error instanceof ApiError && session.error.status === 401) localStorage.removeItem(SESSION_CACHE_KEY);
  }, [session.data, session.error]);

  // Any API call answered with 401 means the session expired: forget cached data and show the login.
  useEffect(() => {
    const onUnauthorized = () => {
      localStorage.removeItem(SESSION_CACHE_KEY);
      queryClient.clear();
      navigate('/login', { replace: true });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [navigate, queryClient]);

  const offline = session.error instanceof ApiError && session.error.status === 0;
  const current = session.data ?? (offline ? readCachedSession() : null);

  if (location.pathname === '/login') {
    return session.data ? <Navigate to="/" replace /> : <LoginPage />;
  }
  if (session.isPending) return <PageLoader />;
  if (!current) {
    if (session.error instanceof ApiError && session.error.status === 401) {
      // Someone opened a link into the app (e.g. shared a reel to it): go there after the login.
      rememberReturnTo(location.pathname + location.search);
      return <Navigate to="/login" replace />;
    }
    return (
      <div className="page">
        <PageLoader label="Keine Verbindung zum Server. Bitte lade die Seite neu." />
      </div>
    );
  }

  const { onboardingDone, tenant } = current;
  if (!onboardingDone && location.pathname !== '/willkommen') return <Navigate to="/willkommen" replace />;

  return (
    <Suspense fallback={<PageLoader />}>
    <Routes>
      <Route path="/willkommen" element={<OnboardingPage />} />
      <Route path="/planen/:weekStart" element={<PlanningPage />} />
      <Route path="/rezepte/:id/kochen" element={<CookModePage />} />
      <Route element={<Layout householdName={tenant.name} />}>
        <Route path="/" element={<Navigate to="/woche" replace />} />
        <Route path="/woche" element={<WeekPage />} />
        <Route path="/woche/:weekStart" element={<WeekPage />} />
        <Route path="/woche/:weekStart/vorkochen" element={<PrepSessionPage />} />
        <Route path="/woche/:weekStart/naehrwerte" element={<NutritionPage />} />
        <Route path="/rezepte" element={<RecipesPage />} />
        <Route path="/rezepte/neu" element={<RecipeFormPage />} />
        <Route path="/rezepte/import" element={<ImportPage />} />
        <Route path="/rezepte/:id" element={<RecipeDetailPage />} />
        <Route path="/rezepte/:id/bearbeiten" element={<RecipeFormPage />} />
        <Route path="/einkauf" element={<ShoppingPage />} />
        <Route path="/einkauf/:weekStart" element={<ShoppingPage />} />
        <Route path="/vorrat" element={<PantryPage />} />
        <Route path="/fitness" element={<FitnessPage />} />
        <Route path="/profil" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/woche" replace />} />
      </Route>
    </Routes>
    </Suspense>
  );
}
