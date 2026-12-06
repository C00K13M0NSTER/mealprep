/**
 * Markets near a German postal code, from OpenStreetMap data.
 *
 * Uses Photon, the public geocoder of komoot (https://photon.komoot.io, data © OpenStreetMap
 * contributors, ODbL). It needs no key, answers fast and – unlike the raw OSM tags – knows
 * the street of nearly every market. Supermarket websites are never read (CLAUDE.md §9).
 *
 * The search runs in the browser, not in the Worker: Photon refuses connections from part
 * of Cloudflare's addresses, so from there almost every second search failed. What leaves
 * the device is the postal code and its centre.
 */
import { STORES, type StoreKey } from './domain';
import type { NearbyStoreDto, NearbyStoresDto } from './types';

const BASE_URL = 'https://photon.komoot.io';
const TIMEOUT_MS = 8_000;
/** Rough bounding box of Germany: keeps foreign postal codes with the same digits out. */
const GERMANY_BBOX = '5.8,47.2,15.1,55.1';
/** Photon returns at most 50 places per request. */
const NEAREST_LIMIT = 50;
const SEARCH_RADIUS_KM = 15;
const BRANCHES_PER_CHAIN = 3;

export type StoreLookupErrorKind = 'not_found' | 'unavailable';

export class StoreLookupError extends Error {
  constructor(
    readonly kind: StoreLookupErrorKind,
    message: string,
  ) {
    super(message);
  }
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    countrycode?: string;
    osm_key?: string;
    osm_value?: string;
  };
}

/** A market named just "Aldi": which of the two companies it is depends on where it stands. */
type Chain = StoreKey | 'aldi';

const CHAINS: { store: Chain; pattern: RegExp }[] = [
  { store: 'aldi_sued', pattern: /\baldi\b.*\bs(ü|ue|u)d\b/i },
  { store: 'aldi_nord', pattern: /\baldi\b.*\bnord\b/i },
  { store: 'aldi', pattern: /\baldi\b/i },
  { store: 'edeka', pattern: /\bedeka\b|^e[ -](center|aktiv|neukauf)/i },
  { store: 'rewe', pattern: /\brewe\b/i },
  { store: 'lidl', pattern: /\blidl\b/i },
  { store: 'kaufland', pattern: /\bkaufland\b/i },
  { store: 'netto', pattern: /\bnetto\b/i },
  { store: 'penny', pattern: /\bpenny\b/i },
  { store: 'norma', pattern: /\bnorma\b/i },
  { store: 'globus', pattern: /\bglobus\b/i },
];

/** Which of our chains a market belongs to, judged by its name. Independent shops give null. */
export function classifyStore(name: string): Chain | null {
  return CHAINS.find((chain) => chain.pattern.test(name))?.store ?? null;
}

/**
 * ALDI Nord or ALDI Süd at a place, roughly along the border between the two companies:
 * Süd has Bavaria, Baden-Württemberg, the south-west, southern Hesse and the Rhineland.
 * Only used where no market nearby carries "Nord" or "Süd" in its name.
 */
export function aldiAt({ lat, lon }: { lat: number; lon: number }): 'aldi_sued' | 'aldi_nord' {
  if (lon >= 10) return lat > 50.45 ? 'aldi_nord' : 'aldi_sued';
  if (lat < 50.6) return 'aldi_sued';
  return lat < 51.5 && lon < 7.2 ? 'aldi_sued' : 'aldi_nord';
}

/** What is searched by name when a chain is not among the nearest markets. */
const LOOKUPS: { query: string; covers: Chain[] }[] = [
  { query: 'Aldi', covers: ['aldi', 'aldi_sued', 'aldi_nord'] },
  ...STORES.filter((store) => !store.key.startsWith('aldi_')).map((store) => ({ query: store.label, covers: [store.key] as Chain[] })),
];

/** Great-circle distance in metres. */
export function distanceMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

/** One more try after a failed connection or a busy service. */
const RETRY_AFTER_MS = [400];

async function photon(fetcher: Fetcher, path: string): Promise<PhotonFeature[]> {
  let response: Response | null = null;
  let failure = 'photon not asked';
  for (let attempt = 0; attempt <= RETRY_AFTER_MS.length; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS[attempt - 1]));
    try {
      // No own headers: anything beyond the plain request would make the browser ask for permission first (CORS preflight).
      response = await fetcher(`${BASE_URL}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      response = null;
      failure = `photon request failed: ${error instanceof Error ? error.name : 'unknown'}`;
      continue;
    }
    if (response.status < 500 && response.status !== 429) break;
    failure = `photon answered ${response.status}`;
    response = null;
  }
  if (!response) throw new StoreLookupError('unavailable', failure);
  if (!response.ok) throw new StoreLookupError('unavailable', `photon answered ${response.status}`);
  try {
    const data = (await response.json()) as { features?: PhotonFeature[] };
    return Array.isArray(data.features) ? data.features : [];
  } catch {
    throw new StoreLookupError('unavailable', 'photon answered without JSON');
  }
}

type Found = Omit<NearbyStoreDto, 'store'> & { store: Chain };

function toStore(feature: PhotonFeature, centre: { lat: number; lon: number }): Found | null {
  const p = feature.properties;
  const [lon, lat] = feature.geometry?.coordinates ?? [];
  if (!p?.name || typeof lat !== 'number' || typeof lon !== 'number') return null;
  const store = classifyStore(p.name);
  if (!store) return null;
  // Photon writes a range of house numbers ("147-159") with a blank.
  const number = (p.housenumber ?? '').trim().replace(/(\d)\s+(?=\d)/g, '$1–');
  return {
    store,
    name: p.name.slice(0, 80),
    street: [p.street?.trim(), number].filter(Boolean).join(' ').slice(0, 120),
    postalCode: (p.postcode ?? '').slice(0, 10),
    city: (p.city ?? '').slice(0, 80),
    distanceM: distanceMeters(centre, { lat, lon }),
  };
}

/**
 * The nearest branches of our chains around a postal code, nearest first, at most three
 * per chain. Chains that are not among the 50 nearest markets (dense cities) are looked
 * up by name, so a Kaufland four kilometres away is still found.
 */
export async function findNearbyStores(
  postalCode: string,
  // Not the bare global: called as a plain function it must not lose its `this`.
  fetcher: Fetcher = (input, init) => fetch(input, init),
): Promise<NearbyStoresDto> {
  const places = await photon(fetcher, `/api/?q=${postalCode}&limit=5&lang=de&bbox=${GERMANY_BBOX}`);
  const place = places.find(
    (f) => f.properties?.osm_value === 'postcode' && f.properties.name === postalCode && f.properties.countrycode === 'DE',
  );
  const [lon, lat] = place?.geometry?.coordinates ?? [];
  if (typeof lat !== 'number' || typeof lon !== 'number') throw new StoreLookupError('not_found', 'postal code unknown');
  const centre = { lat, lon };

  const found: Found[] = [];
  const nearest = await photon(
    fetcher,
    `/reverse?lat=${lat}&lon=${lon}&radius=${SEARCH_RADIUS_KM}&limit=${NEAREST_LIMIT}&osm_tag=shop:supermarket&lang=de`,
  );
  for (const feature of nearest) {
    const store = toStore(feature, centre);
    if (store) found.push(store);
  }

  const missing = LOOKUPS.filter((lookup) => !found.some((store) => lookup.covers.includes(store.store)));
  if (missing.length && nearest.length >= NEAREST_LIMIT) {
    const dLat = SEARCH_RADIUS_KM / 111;
    const dLon = SEARCH_RADIUS_KM / (111 * Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(4)).join(',');
    const lookups = await Promise.allSettled(
      missing.map((lookup) =>
        photon(
          fetcher,
          `/api/?q=${encodeURIComponent(lookup.query)}&lat=${lat}&lon=${lon}&limit=10&osm_tag=shop:supermarket&lang=de&bbox=${bbox}`,
        ),
      ),
    );
    lookups.forEach((lookup, index) => {
      if (lookup.status !== 'fulfilled') return;
      for (const feature of lookup.value) {
        const store = toStore(feature, centre);
        if (store && missing[index]?.covers.includes(store.store) && store.distanceM <= SEARCH_RADIUS_KM * 1000) found.push(store);
      }
    });
  }

  // Markets named just "Aldi" follow the ones nearby that say which company they are, else the map.
  const count = (key: Chain) => found.filter((store) => store.store === key).length;
  const aldi = count('aldi_sued') !== count('aldi_nord') ? (count('aldi_sued') > count('aldi_nord') ? 'aldi_sued' : 'aldi_nord') : aldiAt(centre);
  const resolved: NearbyStoreDto[] = found.map((store) => ({ ...store, store: store.store === 'aldi' ? aldi : store.store }));

  resolved.sort((a, b) => a.distanceM - b.distanceM);
  const perChain = new Map<StoreKey, number>();
  const seen = new Set<string>();
  const stores = resolved.filter((store) => {
    const key = `${store.store}|${store.street}|${store.postalCode}`;
    const count = perChain.get(store.store) ?? 0;
    if (seen.has(key) || count >= BRANCHES_PER_CHAIN) return false;
    seen.add(key);
    perChain.set(store.store, count + 1);
    return true;
  });
  return { postalCode, city: place?.properties?.city ?? '', stores };
}
