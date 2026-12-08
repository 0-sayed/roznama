import { geoCentroid, geoEqualEarth, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection, MultiPoint } from 'geojson';
import { alpha2ToNumeric, isValid } from 'i18n-iso-countries';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import detailed from 'world-atlas/countries-50m.json';
import outline from 'world-atlas/countries-110m.json';

const mapWidth = 960;
const mapHeight = 440;
const antarctica = '010';
const minRadius = 4;
const maxRadius = 18;

type CountryTopology = Topology<{ countries: GeometryCollection }>;

function isCountryTopology(value: unknown): value is CountryTopology {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'Topology' &&
    'objects' in value &&
    typeof value.objects === 'object' &&
    value.objects !== null &&
    'countries' in value.objects
  );
}

function countries(topology: unknown): FeatureCollection {
  if (!isCountryTopology(topology)) throw new Error('Invalid world atlas');
  return feature(topology, topology.objects.countries);
}

const atlas = {
  detailed: countries(detailed).features.filter(({ id }) => id !== antarctica),
  outline: countries(outline).features.filter(({ id }) => id !== antarctica),
};
const centroids = new Map(
  atlas.detailed.flatMap((shape) =>
    typeof shape.id === 'string'
      ? [[shape.id, geoCentroid(shape)] as const]
      : [],
  ),
);

// Zoom to the countries that have users, but never closer than a regional view.
function viewport(points: [number, number][]): Feature<MultiPoint> | undefined {
  if (!points.length) return undefined;
  const lons = points.map(([lon]) => lon);
  const lats = points.map(([, lat]) => lat);
  const span = (values: number[], padding: number, minimum: number) => {
    const low = Math.min(...values) - padding;
    const high = Math.max(...values) + padding;
    const extra = Math.max(0, minimum - (high - low)) / 2;
    return [low - extra, high + extra] as const;
  };
  const [west, east] = span(lons, 12, 56);
  const [south, north] = span(lats, 8, 30);
  if (west < -180 || east > 180) return undefined;
  return {
    type: 'Feature',
    properties: null,
    geometry: {
      type: 'MultiPoint',
      coordinates: [
        [west, Math.max(-85, south)],
        [east, Math.min(85, north)],
        [west, Math.min(85, north)],
        [east, Math.max(-85, south)],
      ],
    },
  };
}

export interface CountryCount {
  country: string | null;
  count: number;
}

export function buildWorldMap(rows: readonly CountryCount[]) {
  const known = rows.flatMap(({ country, count }) => {
    const numeric =
      country !== null && isValid(country)
        ? alpha2ToNumeric(country)
        : undefined;
    const point = numeric ? centroids.get(numeric) : undefined;
    return country && point ? [{ country, count, point }] : [];
  });
  const focus = viewport(known.map(({ point }) => point));
  const world: FeatureCollection = {
    type: 'FeatureCollection',
    features: atlas.outline,
  };
  const projection = geoEqualEarth()
    .fitExtent(
      [
        [4, 4],
        [mapWidth - 4, mapHeight - 4],
      ],
      focus ?? world,
    )
    .clipExtent([
      [0, 0],
      [mapWidth, mapHeight],
    ]);
  const regional =
    focus !== undefined &&
    (projection.invert?.([mapWidth, mapHeight / 2])?.[0] ?? 180) -
      (projection.invert?.([0, mapHeight / 2])?.[0] ?? -180) <
      120;
  const path = geoPath(projection).digits(1);
  const land = (regional ? atlas.detailed : atlas.outline).flatMap((shape) => {
    const d = path(shape);
    return d ? [d] : [];
  });
  const largest = Math.max(1, ...known.map(({ count }) => count));
  const markers = known
    .flatMap(({ country, count, point }) => {
      const projected = projection(point);
      if (!projected) return [];
      return [
        {
          country,
          name: countryName(country),
          count,
          x: Math.round(projected[0] * 10) / 10,
          y: Math.round(projected[1] * 10) / 10,
          r:
            Math.round(
              (minRadius +
                (maxRadius - minRadius) * Math.sqrt(count / largest)) *
                10,
            ) / 10,
        },
      ];
    })
    .sort((a, b) => b.r - a.r);
  return { width: mapWidth, height: mapHeight, land, markers };
}

const regionNames = new Intl.DisplayNames(['ar'], {
  type: 'region',
  fallback: 'code',
});

export function countryName(code: string) {
  return isValid(code) ? (regionNames.of(code) ?? code) : code;
}
