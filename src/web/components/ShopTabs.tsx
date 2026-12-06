import { NavLink } from 'react-router';
import { cx } from './ui';

const tab = ({ isActive }: { isActive: boolean }) =>
  cx(
    'inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold transition-colors',
    isActive ? 'bg-forest-900 text-white' : 'text-forest-900 hover:bg-forest-100',
  );

/** "Einkauf" holds two things: the list for a week and what is always at home. */
export function ShopTabs() {
  return (
    <nav aria-label="Einkauf" className="bg-forest-50 mb-4 inline-flex rounded-full p-0.5">
      <NavLink to="/einkauf" className={tab}>
        Einkaufsliste
      </NavLink>
      <NavLink to="/vorrat" className={tab}>
        Vorrat
      </NavLink>
    </nav>
  );
}
