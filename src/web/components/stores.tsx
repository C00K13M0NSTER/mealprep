import { STORES, type StoreKey } from '../../shared/domain';
import type { StoreBranch } from '../../shared/schemas';
import aldiNord from '../assets/stores/aldi_nord.svg';
import aldiSued from '../assets/stores/aldi_sued.svg';
import edeka from '../assets/stores/edeka.svg';
import globus from '../assets/stores/globus.svg';
import kaufland from '../assets/stores/kaufland.svg';
import lidl from '../assets/stores/lidl.svg';
import netto from '../assets/stores/netto.svg';
import norma from '../assets/stores/norma.svg';
import penny from '../assets/stores/penny.svg';
import rewe from '../assets/stores/rewe.svg';
import { cx } from './ui';

const LOGOS: Record<StoreKey, string> = {
  edeka,
  rewe,
  lidl,
  kaufland,
  aldi_sued: aldiSued,
  aldi_nord: aldiNord,
  netto,
  penny,
  norma,
  globus,
};

/** The logo of a chain. The box is set by the caller; the logo keeps its proportions inside it. */
export function StoreLogo({ store, className }: { store: StoreKey; className?: string }) {
  const label = STORES.find((s) => s.key === store)?.label ?? store;
  return <img src={LOGOS[store]} alt={label} className={cx('object-contain', className)} draggable={false} />;
}

/** "350 m" or "1,2 km". */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(50, Math.round(meters / 50) * 50)} m`;
  return `${(meters / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
}

/** "Venloer Straße 287, 50823 Köln" – as much of it as is known. */
export function branchAddress(branch: StoreBranch): string {
  return [branch.street, [branch.postalCode, branch.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}
