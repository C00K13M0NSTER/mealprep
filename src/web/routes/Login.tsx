import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon, Logo } from '../components/icons';
import { cx, Spinner } from '../components/ui';
import { api, errorMessage, keys } from '../lib/api';
import { takeReturnTo } from '../lib/returnTo';

const MIN_LENGTH = 4;
const MAX_LENGTH = 8;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

/** PIN login with a large on-screen keypad for the kitchen tablet (CLAUDE.md §4). */
export function LoginPage() {
  const [pin, setPin] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const login = useMutation({
    mutationFn: (value: string) => api.login(value),
    onSuccess: (session) => {
      queryClient.setQueryData(keys.session, session);
      navigate(session.onboardingDone ? (takeReturnTo() ?? '/woche') : '/willkommen', { replace: true });
    },
    onError: () => setPin(''),
  });
  const { mutate, isPending, reset } = login;

  const press = useCallback(
    (digit: string) => {
      if (isPending) return;
      reset();
      setPin((current) => (current.length < MAX_LENGTH ? current + digit : current));
    },
    [isPending, reset],
  );
  const erase = useCallback(() => setPin((current) => current.slice(0, -1)), []);
  const submit = useCallback(() => {
    if (pin.length >= MIN_LENGTH && !isPending) mutate(pin);
  }, [pin, isPending, mutate]);

  // Hardware keyboards work as well.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === 'Backspace') erase();
      else if (event.key === 'Enter') submit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press, erase, submit]);

  const keyClass =
    'flex h-[4.5rem] items-center justify-center rounded-3xl text-2xl font-bold transition-colors select-none sm:h-20 sm:text-3xl';

  return (
    <main className="bg-forest-900 flex min-h-dvh flex-col items-center justify-center px-4 py-8 text-white">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Logo className="text-2xl" />
          <h1 className="text-2xl">Willkommen zurück</h1>
          <p className="text-forest-100">Gib die PIN eures Haushalts ein.</p>
        </div>

        <div
          className="mb-3 flex h-12 items-center justify-center gap-3"
          role="status"
          aria-label={`${pin.length} Ziffern eingegeben`}
        >
          {Array.from({ length: Math.max(6, pin.length) }, (_, index) => (
            <span
              key={index}
              className={cx(
                'h-4 w-4 rounded-full border-2 transition-colors',
                index < pin.length ? 'border-accent bg-accent' : 'border-forest-200/60',
              )}
            />
          ))}
        </div>

        <div className="mb-4 min-h-12 text-center" aria-live="assertive">
          {login.isError ? (
            <p className="bg-danger-soft text-danger inline-flex items-center gap-2 rounded-3xl px-4 py-2 text-left font-semibold">
              <Icon name="alert" size={18} />
              {errorMessage(login.error)}
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-3 gap-3">
          {KEYS.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => press(digit)}
              className={cx(keyClass, 'bg-forest-800 hover:bg-forest-700 active:bg-forest-600')}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={erase}
            disabled={!pin.length}
            aria-label="Letzte Ziffer löschen"
            className={cx(keyClass, 'text-forest-100 hover:bg-forest-800 disabled:opacity-40')}
          >
            <Icon name="chevronLeft" size={30} />
          </button>
          <button
            type="button"
            onClick={() => press('0')}
            className={cx(keyClass, 'bg-forest-800 hover:bg-forest-700 active:bg-forest-600')}
          >
            0
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={pin.length < MIN_LENGTH || isPending}
            aria-label="Anmelden"
            className={cx(keyClass, 'bg-accent text-forest-950 hover:bg-accent-strong disabled:opacity-40')}
          >
            {isPending ? <Spinner size={28} /> : <Icon name="check" size={32} strokeWidth={3} />}
          </button>
        </div>
      </div>
    </main>
  );
}
