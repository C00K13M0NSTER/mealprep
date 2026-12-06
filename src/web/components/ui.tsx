import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './icons';

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
export { cx };

// ------------------------------------------------------------------ Button
type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-forest-950 hover:bg-accent-strong active:bg-accent-strong',
  dark: 'bg-forest-900 text-white hover:bg-forest-800 active:bg-forest-950',
  secondary: 'bg-white text-ink border border-line hover:bg-forest-50 active:bg-forest-100',
  ghost: 'text-forest-900 hover:bg-forest-100 active:bg-forest-200',
  danger: 'bg-danger-soft text-danger hover:bg-red-100',
};
const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-11 px-3.5 text-sm gap-1.5',
  md: 'min-h-12 px-5 text-base gap-2',
  lg: 'min-h-14 px-7 text-lg gap-2.5',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  loading?: boolean;
  block?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  loading,
  block,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center rounded-full font-semibold transition-colors select-none',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        block && 'w-full',
        className,
      )}
      {...props}
    >
      {loading ? <Spinner size={18} /> : icon ? <Icon name={icon} size={size === 'sm' ? 16 : 18} /> : null}
      {children}
    </button>
  );
}

/** Square icon-only button with a 44px touch target and an accessible name. */
export function IconButton({
  icon,
  label,
  active,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'bg-forest-900 text-white' : 'text-forest-900 hover:bg-forest-100',
        className,
      )}
      {...props}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

// ------------------------------------------------------------------ Chip
export function Chip({
  selected,
  onToggle,
  children,
  icon,
  leading,
  disabled,
}: {
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
  icon?: IconName;
  /** Something other than an icon in front of the label, e.g. a person's avatar. */
  leading?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      className={cx(
        'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-[0.95rem] font-semibold transition-colors',
        'disabled:opacity-50',
        selected ? 'bg-forest-900 text-white' : 'text-ink border-line border bg-white hover:bg-forest-50',
      )}
    >
      {selected ? (
        <span className="bg-accent text-forest-950 inline-flex h-5 w-5 items-center justify-center rounded-full">
          <Icon name="check" size={13} strokeWidth={3} />
        </span>
      ) : icon ? (
        <Icon name={icon} size={18} className="text-forest-700" />
      ) : (
        (leading ?? null)
      )}
      {children}
    </button>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'dark' | 'warn' }) {
  const tones = {
    neutral: 'bg-forest-50 text-forest-900',
    accent: 'bg-accent-soft text-forest-900',
    dark: 'bg-forest-900 text-white',
    warn: 'bg-warn-soft text-warn',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  );
}

// ------------------------------------------------------------------ feedback
export function Spinner({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cx('animate-spin', className)}
      role="status"
      aria-label="Lädt"
    >
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function PageLoader({ label = 'Lädt …' }: { label?: string }) {
  return (
    <div className="text-muted flex min-h-[40vh] flex-col items-center justify-center gap-3" role="status">
      <Spinner size={32} className="text-forest-700" />
      <span>{label}</span>
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
  action,
}: {
  tone?: 'info' | 'warn' | 'error' | 'success';
  children: ReactNode;
  action?: ReactNode;
}) {
  const tones = {
    info: 'bg-forest-50 text-forest-900 border-forest-100',
    warn: 'bg-warn-soft text-warn border-amber-200',
    error: 'bg-danger-soft text-danger border-red-200',
    success: 'bg-accent-soft text-forest-900 border-lime-200',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-2xl border px-4 py-3 text-[0.95rem]', tones[tone])}
    >
      <Icon name={tone === 'error' || tone === 'warn' ? 'alert' : tone === 'success' ? 'check' : 'info'} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
      {icon ? (
        <div className="bg-forest-50 text-forest-700 flex h-16 w-16 items-center justify-center rounded-full" aria-hidden="true">
          <Icon name={icon} size={30} strokeWidth={1.75} />
        </div>
      ) : null}
      <h2 className="text-xl">{title}</h2>
      {children ? <p className="text-muted max-w-md">{children}</p> : null}
      {action}
    </div>
  );
}

// ------------------------------------------------------------------ form controls
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p id={`${id}-error`} className="text-danger mt-1 text-sm">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-muted mt-1 text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-center justify-between gap-4">
      <label htmlFor={id} className="cursor-pointer">
        <span className="font-semibold">{label}</span>
        {description ? <span className="text-muted block text-sm">{description}</span> : null}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative h-8 w-14 shrink-0 rounded-full transition-colors',
          checked ? 'bg-forest-800' : 'bg-forest-200',
        )}
      >
        <span
          className={cx(
            'absolute top-1 left-1 h-6 w-6 rounded-full bg-white shadow transition-transform',
            checked && 'translate-x-6',
          )}
        />
      </button>
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
  step = 1,
  label,
  format = (v) => String(v),
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  format?: (value: number) => string;
}) {
  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label={label}>
      <IconButton icon="minus" label={`${label} verringern`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))} className="border-line border bg-white" />
      <output className="min-w-12 text-center text-lg font-bold tabular-nums" aria-live="polite">
        {format(value)}
      </output>
      <IconButton icon="plus" label={`${label} erhöhen`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))} className="border-line border bg-white" />
    </div>
  );
}

// ------------------------------------------------------------------ Modal
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cx(
        'text-ink m-auto max-h-[92dvh] w-[calc(100vw-1.5rem)] overflow-hidden rounded-3xl bg-white p-0 shadow-2xl',
        wide ? 'max-w-3xl' : 'max-w-lg',
      )}
    >
      {open ? (
        <div className="flex max-h-[92dvh] flex-col">
          <header className="border-line flex items-center justify-between gap-3 border-b px-5 py-3">
            <h2 id={titleId} className="text-lg">
              {title}
            </h2>
            <IconButton icon="x" label="Schließen" onClick={onClose} />
          </header>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <footer className="border-line flex flex-wrap justify-end gap-2 border-t px-5 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}

// ------------------------------------------------------------------ Toasts
interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}
const ToastContext = createContext<(message: string, tone?: Toast['tone']) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const push = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = ++counter.current;
    setToasts((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), tone === 'error' ? 6000 : 3500);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex flex-col items-center gap-2 px-4 lg:bottom-6" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={cx(
              'animate-fade-up pointer-events-auto flex max-w-md items-center gap-2 rounded-full px-5 py-3 text-[0.95rem] font-semibold shadow-lg',
              toast.tone === 'error' ? 'bg-danger text-white' : 'bg-forest-900 text-white',
            )}
          >
            <Icon name={toast.tone === 'error' ? 'alert' : toast.tone === 'info' ? 'info' : 'check'} size={18} />
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ------------------------------------------------------------------ misc
/** Circular progress such as "80 % verplant". */
export function ProgressRing({ percent, size = 64, label }: { percent: number; size?: number; label: string }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const over = percent > 100;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={label}>
      <circle cx="32" cy="32" r={radius} fill="none" stroke="var(--color-forest-100)" strokeWidth="7" />
      <circle
        cx="32"
        cy="32"
        r={radius}
        fill="none"
        stroke={over ? 'var(--color-danger)' : 'var(--color-forest-700)'}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped / 100)}
        transform="rotate(-90 32 32)"
      />
      <text x="32" y="37" textAnchor="middle" fontSize="15" fontWeight="700" fill="currentColor">
        {Math.round(percent)}%
      </text>
    </svg>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl sm:text-3xl">{title}</h1>
        {subtitle ? <p className="text-muted mt-1">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 max-sm:w-full">{actions}</div> : null}
    </header>
  );
}

export function Section({ title, description, children, actions }: { title: string; description?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">{title}</h2>
          {description ? <p className="text-muted mt-0.5 text-sm">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}
