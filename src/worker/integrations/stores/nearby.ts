/**
 * Markets near a German postal code, from OpenStreetMap data.
 *
 * Uses Photon, the public geocoder of komoot (https://photon.komoot.io, data © OpenStreetMap
 * contributors, ODbL). It needs no key, answers fast and – unlike the raw OSM tags – knows
 * the street of nearly every market. Supermarket websites are never read (CLAUDE.md §9).
 * Only the postal code and its centre leave the app.
 */
import { STORES, type StoreKey } from '../../../shared/domain';
import type { NearbyStoreDto, NearbyStoresDto } from '../../../shared/types';

const BASE_URL = 'https://photon.komoot.io';
const TIMEOUT_MS = 8_000;
const USER_AGENT = 'mealprep (private household meal planner)';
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

const CHAINS: { store: StoreKey; pattern: RegExp }[] = [
  { store: 'aldi_sued', pattern: /\baldi\b.*\bs(ü|ue|u)d\b/i },
  { store: 'aldi_nord', pattern: /\baldi\b.*\bnord\b/i },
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
export function classifyStore(name: string): StoreKey | null {
  return CHAINS.find((chain) => chain.pattern.test(name))?.store ?? null;
}

/** Great-circle distance in metres. */
export function distanceMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)));
}

async function photon(fetcher: Fetcher, path: string): Promise<PhotonFeature[]> {
  let response: Response;
  try {
    response = await fetcher(`${BASE_URL}${path}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new StoreLookupError('unavailable', `photon request failed: ${error instanceof Error ? error.name : 'unknown'}`);
  }
  if (!response.ok) throw new StoreLookupError('unavailable', `photon answered ${response.status}`);
  try {
    const data = (await response.json()) as { features?: PhotonFeature[] };
    return Array.isArray(data.features) ? data.features : [];
  } catch {
    throw new StoreLookupError('unavailable', 'photon answered without JSON');
  }
}

function toStore(feature: PhotonFeature, centre: { lat: number; lon: number }): NearbyStoreDto | null {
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
  // Not the bare global: called as a plain function it must not lose its `this` (see BringClient).
  fetcher: Fetcher = (input, init) => fetch(input, init),
): Promise<NearbyStoresDto> {
  const places = await photon(fetcher, `/api/?q=${postalCode}&limit=5&lang=de&bbox=${GERMANY_BBOX}`);
  const place = places.find(
    (f) => f.properties?.osm_value === 'postcode' && f.properties.name === postalCode && f.properties.countrycode === 'DE',
  );
  const [lon, lat] = place?.geometry?.coordinates ?? [];
  if (typeof lat !== 'number' || typeof lon !== 'number') throw new StoreLookupError('not_found', 'postal code unknown');
  const centre = { lat, lon };

  const found: NearbyStoreDto[] = [];
  const nearest = await photon(
    fetcher,
    `/reverse?lat=${lat}&lon=${lon}&radius=${SEARCH_RADIUS_KM}&limit=${NEAREST_LIMIT}&osm_tag=shop:supermarket&lang=de`,
  );
  for (const feature of nearest) {
    const store = toStore(feature, centre);
    if (store) found.push(store);
  }

  const has = (key: StoreKey) => found.some((store) => store.store === key);
  // ALDI Nord and Süd share the country between them: where one is, the other need not be searched.
  const aldi = has('aldi_sued') || has('aldi_nord');
  const missing = STORES.filter((chain) => !has(chain.key) && !(aldi && chain.key.startsWith('aldi_')));
  if (missing.length && nearest.length >= NEAREST_LIMIT) {
    const dLat = SEARCH_RADIUS_KM / 111;
    const dLon = SEARCH_RADIUS_KM / (111 * Math.cos((lat * Math.PI) / 180));
    const bbox = [lon - dLon, lat - dLat, lon + dLon, lat + dLat].map((v) => v.toFixed(4)).join(',');
    const lookups = await Promise.allSettled(
      missing.map((chain) =>
        photon(
          fetcher,
          `/api/?q=${encodeURIComponent(chain.label)}&lat=${lat}&lon=${lon}&limit=5&osm_tag=shop:supermarket&lang=de&bbox=${bbox}`,
        ),
      ),
    );
    lookups.forEach((lookup, index) => {
      if (lookup.status !== 'fulfilled') return;
      for (const feature of lookup.value) {
        const store = toStore(feature, centre);
        if (store && store.store === missing[index]?.key && store.distanceM <= SEARCH_RADIUS_KM * 1000) found.push(store);
      }
    });
  }

  found.sort((a, b) => a.distanceM - b.distanceM);
  const perChain = new Map<StoreKey, number>();
  const seen = new Set<string>();
  const stores = found.filter((store) => {
    const key = `${store.store}|${store.street}|${store.postalCode}`;
    const count = perChain.get(store.store) ?? 0;
    if (seen.has(key) || count >= BRANCHES_PER_CHAIN) return false;
    seen.add(key);
    perChain.set(store.store, count + 1);
    return true;
  });
  return { postalCode, city: place?.properties?.city ?? '', stores };
}
