import { describe, expect, it } from 'vitest';
import { aldiAt, classifyStore, findNearbyStores, StoreLookupError } from '../src/worker/integrations/stores/nearby';

const CENTRE = { lat: 50.95, lon: 6.92 };

const postcode = (name: string, countrycode = 'DE') => ({
  geometry: { coordinates: [CENTRE.lon, CENTRE.lat] },
  properties: { osm_key: 'place', osm_value: 'postcode', name, city: 'Köln', countrycode },
});

/** A market `north` degrees north of the centre (0.009° ≈ 1 km). */
const market = (name: string, north: number, street = 'Hauptstraße', housenumber = '1') => ({
  geometry: { coordinates: [CENTRE.lon, CENTRE.lat + north] },
  properties: { osm_key: 'shop', osm_value: 'supermarket', name, street, housenumber, postcode: '50823', city: 'Köln', countrycode: 'DE' },
});

function fakePhoton(answers: { postcodes?: unknown[]; nearest?: unknown[]; byName?: Record<string, unknown[]>; fail?: 'reverse'; failFirst?: number }) {
  const calls: string[] = [];
  let toFail = answers.failFirst ?? 0;
  const fetcher = async (input: string) => {
    const url = new URL(input);
    calls.push(`${url.pathname}?${url.searchParams.get('q') ?? ''}`);
    if (toFail-- > 0) return new Response('', { status: 521 });
    if (url.pathname === '/reverse') {
      if (answers.fail === 'reverse') return new Response('busy', { status: 503 });
      return Response.json({ features: answers.nearest ?? [] });
    }
    const q = url.searchParams.get('q') ?? '';
    return Response.json({ features: /^\d{5}$/.test(q) ? (answers.postcodes ?? []) : (answers.byName?.[q] ?? []) });
  };
  return { calls, fetcher };
}

describe('markets near a postal code', () => {
  it('tells our chains apart by name and ignores other shops', () => {
    expect(classifyStore('REWE City')).toBe('rewe');
    expect(classifyStore('Aldi Süd')).toBe('aldi_sued');
    expect(classifyStore('ALDI Nord')).toBe('aldi_nord');
    expect(classifyStore('Aldi')).toBe('aldi');
    expect(classifyStore('Netto Marken-Discount')).toBe('netto');
    expect(classifyStore('EDEKA Heyßel')).toBe('edeka');
    expect(classifyStore('E center')).toBe('edeka');
    expect(classifyStore('Alnatura Super Natur Markt')).toBeNull();
    expect(classifyStore('Basar Ankara')).toBeNull();
  });

  it('lists the nearest branches with street and distance, nearest first, three per chain', async () => {
    const { fetcher, calls } = fakePhoton({
      postcodes: [postcode('50823', 'LT'), postcode('50823')],
      nearest: [
        market('Lidl', 0.018, 'Hornstraße', '88'),
        market('REWE', 0.001, 'Subbelrather Straße', '168'),
        market('Denns BioMarkt', 0.002),
        market('REWE City', 0.004, 'Venloer Straße', '310 312'),
        market('REWE', 0.006, 'Lenauplatz', '3'),
        market('Rewe Center', 0.03, 'Venloer Straße', '601'),
      ],
    });
    const result = await findNearbyStores('50823', fetcher);

    expect(result).toMatchObject({ postalCode: '50823', city: 'Köln' });
    expect(result.stores.map((s) => `${s.store} ${s.street}`)).toEqual([
      'rewe Subbelrather Straße 168',
      'rewe Venloer Straße 310–312',
      'rewe Lenauplatz 3',
      'lidl Hornstraße 88',
    ]);
    expect(result.stores[0]?.distanceM).toBeGreaterThan(90);
    expect(result.stores[0]?.distanceM).toBeLessThan(130);
    // Fewer than 50 markets around: the list is complete, no chain is searched by name.
    expect(calls).toEqual(['/api/?50823', '/reverse?']);
  });

  it('searches chains by name that are not among the 50 nearest markets', async () => {
    const { fetcher, calls } = fakePhoton({
      postcodes: [postcode('50823')],
      nearest: Array.from({ length: 50 }, (_, i) => market(i % 2 ? 'REWE' : 'Aldi Süd', 0.001 * (i + 1), 'Ring', String(i + 1))),
      byName: { Kaufland: [market('Kaufland', 0.04, 'Thebäerstraße', '9'), market('Kaufland', 0.4, 'Fernweg', '1')] },
    });
    const result = await findNearbyStores('50823', fetcher);

    expect(result.stores.filter((s) => s.store === 'kaufland').map((s) => s.street)).toEqual(['Thebäerstraße 9']);
    expect(calls).toContain('/api/?Kaufland');
    // ALDI Süd is there, so ALDI is not looked for by name.
    expect(calls).not.toContain('/api/?Aldi');
    expect(calls.length).toBeLessThanOrEqual(10);
  });

  it('decides for markets named just "Aldi" whether they are Nord or Süd', async () => {
    // Others nearby say what they are: the plain ones follow them.
    const mixed = await findNearbyStores('50823', fakePhoton({ postcodes: [postcode('50823')], nearest: [market('Aldi', 0.001), market('Aldi Süd', 0.002, 'Ring', '2')] }).fetcher);
    expect(mixed.stores.map((s) => s.store)).toEqual(['aldi_sued', 'aldi_sued']);
    // Nobody says it: the place decides (the test centre lies in Cologne).
    const plain = await findNearbyStores('50823', fakePhoton({ postcodes: [postcode('50823')], nearest: [market('Aldi', 0.001)] }).fetcher);
    expect(plain.stores.map((s) => s.store)).toEqual(['aldi_sued']);
    expect(aldiAt({ lat: 52.52, lon: 13.4 })).toBe('aldi_nord'); // Berlin
    expect(aldiAt({ lat: 53.55, lon: 10.0 })).toBe('aldi_nord'); // Hamburg
    expect(aldiAt({ lat: 51.05, lon: 13.74 })).toBe('aldi_nord'); // Dresden
    expect(aldiAt({ lat: 48.14, lon: 11.58 })).toBe('aldi_sued'); // München
    expect(aldiAt({ lat: 50.11, lon: 8.68 })).toBe('aldi_sued'); // Frankfurt
    expect(aldiAt({ lat: 51.51, lon: 7.47 })).toBe('aldi_nord'); // Dortmund
  });

  it('tries again when a connection to the map service fails', async () => {
    const { fetcher, calls } = fakePhoton({ postcodes: [postcode('50823')], nearest: [market('Lidl', 0.01)], failFirst: 2 });
    const result = await findNearbyStores('50823', fetcher);
    expect(result.stores.map((s) => s.store)).toEqual(['lidl']);
    expect(calls).toEqual(['/api/?50823', '/api/?50823', '/api/?50823', '/reverse?']);
  });

  it('reports an unknown postal code and an unreachable service differently', async () => {
    await expect(findNearbyStores('00000', fakePhoton({ postcodes: [] }).fetcher)).rejects.toMatchObject({ kind: 'not_found' });
    const down = findNearbyStores('50823', fakePhoton({ postcodes: [postcode('50823')], fail: 'reverse' }).fetcher);
    await expect(down).rejects.toBeInstanceOf(StoreLookupError);
    await expect(down).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
