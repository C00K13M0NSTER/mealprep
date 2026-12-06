import { NavLink, Outlet } from 'react-router';
import { Icon, Logo, type IconName } from './icons';
import { cx } from './ui';

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/woche', label: 'Woche', icon: 'calendar' },
  { to: '/rezepte', label: 'Rezepte', icon: 'book' },
  { to: '/einkauf', label: 'Einkauf', icon: 'cart' },
  { to: '/vorrat', label: 'Vorrat', icon: 'box' },
  { to: '/fitness', label: 'Fitness', icon: 'dumbbell' },
  { to: '/profil', label: 'Profil', icon: 'user' },
];

/** App frame: side rail on tablets and desktops, bottom tab bar on phones. */
export function Layout({ householdName }: { householdName: string }) {
  return (
    <div className="lg:flex lg:min-h-dvh">
      <a
        href="#inhalt"
        className="bg-forest-900 sr-only z-50 rounded-full px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Zum Inhalt springen
      </a>

      <aside className="bg-forest-900 hidden w-56 shrink-0 flex-col p-4 text-white lg:flex">
        <Logo className="mb-8 px-2 pt-2 text-xl" />
        <nav aria-label="Hauptnavigation" className="flex flex-col gap-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cx(
                  'flex min-h-12 items-center gap-3 rounded-2xl px-4 font-semibold transition-colors',
                  isActive ? 'bg-accent text-forest-950' : 'text-forest-50 hover:bg-forest-800',
                )
              }
            >
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <p className="text-forest-200 mt-auto px-2 text-sm">{householdName}</p>
      </aside>

      <main id="inhalt" className="min-w-0 flex-1" tabIndex={-1}>
        <Outlet />
      </main>

      <nav
        aria-label="Hauptnavigation"
        className="border-line safe-bottom fixed inset-x-0 bottom-0 z-40 flex border-t bg-white/95 backdrop-blur lg:hidden"
      >
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cx(
                'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 pt-1.5 text-xs font-semibold',
                isActive ? 'text-forest-900' : 'text-muted',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span className={cx('rounded-full px-3 py-1 sm:px-4', isActive && 'bg-accent')}>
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
