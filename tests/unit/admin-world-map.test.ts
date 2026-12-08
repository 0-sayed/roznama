import { describe, expect, it } from 'vitest';
import { buildWorldMap, countryName } from '../../src/modules/admin/world-map';

const inside = (map: ReturnType<typeof buildWorldMap>) =>
  map.markers.every(
    ({ x, y }) => x > 0 && x < map.width && y > 0 && y < map.height,
  );

describe('buildWorldMap', () => {
  it('zooms to a regional view with one proportional marker per known country', () => {
    const map = buildWorldMap([
      { country: 'SA', count: 9 },
      { country: 'BH', count: 1 },
      { country: null, count: 4 },
      { country: 'ZZ', count: 2 },
    ]);
    expect(map.markers.map(({ country }) => country)).toEqual(['SA', 'BH']);
    expect(inside(map)).toBe(true);
    const [saudi, bahrain] = map.markers;
    expect(saudi?.r).toBeGreaterThan(bahrain?.r ?? Infinity);
    expect(bahrain?.r).toBeGreaterThanOrEqual(4);
    expect(Math.abs((saudi?.x ?? 0) - (bahrain?.x ?? 0))).toBeGreaterThan(30);
    expect(map.land.length).toBeGreaterThan(10);
    expect(map.land.length).toBeLessThan(150);
    expect(map.land.every((path) => path.startsWith('M'))).toBe(true);
  });

  it('draws larger markers first so smaller ones stay visible', () => {
    const map = buildWorldMap([
      { country: 'BH', count: 1 },
      { country: 'SA', count: 9 },
      { country: 'US', count: 3 },
    ]);
    expect(map.markers.map(({ country }) => country)).toEqual([
      'SA',
      'US',
      'BH',
    ]);
    expect(inside(map)).toBe(true);
  });

  it('keeps markers near the antimeridian on the map', () => {
    for (const country of ['NZ', 'FJ']) {
      const map = buildWorldMap([{ country, count: 1 }]);
      expect(map.markers.map((marker) => marker.country)).toEqual([country]);
      expect(inside(map)).toBe(true);
    }
  });

  it('shows the whole world without markers when no country is known', () => {
    const map = buildWorldMap([{ country: null, count: 3 }]);
    expect(map.markers).toEqual([]);
    expect(map.land.length).toBeGreaterThan(150);
  });
});

describe('countryName', () => {
  it('names countries in Arabic and falls back to the code', () => {
    expect(countryName('SA')).toContain('السعودية');
    expect(countryName('EG')).toBe('مصر');
    expect(countryName('ZZ')).toBe('ZZ');
  });
});
