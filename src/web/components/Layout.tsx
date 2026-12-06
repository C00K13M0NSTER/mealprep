import { NavLink, Outlet, useLocation } from 'react-router';
import { Icon, Logo, type IconName } from './icons';
import { cx } from './ui';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/woche', label: 'Woche', icon: 'calendar' },
  { to: '/rezepte', label: 'Rezepte', icon: 'book' },
  { to: '/einkauf', label: 'Einkauf', icon: 'cart' },
  { to: '/fitness', label: 'Fitness', icon: 'dumbbell' },
  { to: '/profil', label: 'Profil', icon: 'user' },
];

/** App frame: top bar on tablets in landscape and on desktops, bottom tab bar on phones and tablets in portrait. */
export function Layout({ householdName }: { householdName: string }) {
  const { pathname } = useLocation();
  // The pantry lives inside "Einkauf": its page keeps that destination lit.
  const isCurrent = (to: string, isActive: boolean) => isActive || (to === '/einkauf' && pathname.startsWith('/vorrat'));
  return (
    <div className="lg:flex lg:min-h-dvh lg:flex-col">
      <a
        href="#inhalt"
        className="bg-accent text-forest-950 sr-only z-50 rounded-full px-4 py-2 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Zum Inhalt springen
      </a>

      <header className="bg-forest-900 [&_:focus-visible]:outline-accent hidden h-15 shrink-0 text-white lg:block">
        <div className="mx-auto flex h-full w-full max-w-[94rem] items-center gap-6 px-6">
          <Logo className="text-xl" />
          <nav aria-label="Hauptnavigation" className="flex items-center gap-1">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cx(
                    'flex min-h-11 items-center rounded-full px-4 font-semibold transition-colors',
                    isCurrent(item.to, isActive) ? 'bg-accent text-forest-950' : 'text-forest-50 hover:bg-forest-800',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <p className="text-forest-200 ml-auto truncate text-sm">{householdName}</p>
        </div>
      </header>

      <main id="inhalt" className="min-w-0 flex-1" tabIndex={-1}>
        <Outlet />
      </main>

      <nav
        aria-label="Hauptnavigation"
        className="border-line safe-bottom fixed inset-x-0 bottom-0 z-40 flex border-t bg-white lg:hidden"
      >
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cx(
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 text-xs font-semibold',
                isCurrent(item.to, isActive) ? 'text-forest-900' : 'text-muted',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cx('rounded-full px-3 py-1 sm:px-4', isCurrent(item.to, isActive) && 'bg-accent')}>
                  <Icon name={item.icon} size={22} />
                </span>
                {item.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}