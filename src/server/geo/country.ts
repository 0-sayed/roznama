import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { Reader, type CountryResponse } from 'maxmind';

export const countryDatabasePath = join(
  'node_modules',
  '@ip-location-db',
  'dbip-country-mmdb',
  'dbip-country.mmdb',
);

let reader: Reader<CountryResponse> | undefined;

function openReader() {
  reader ??= new Reader<CountryResponse>(
    readFileSync(join(process.cwd(), countryDatabasePath)),
  );
  return reader;
}

export function countryForIp(ip: string | null | undefined): string | null {
  if (!ip || !isIP(ip)) return null;
  const record: unknown = openReader().get(ip);
  const code = recordCode(record);
  return code && /^[A-Z]{2}$/.test(code) ? code : null;
}

// The packaged DB-IP file still uses the older flat country_code layout.
function recordCode(record: unknown) {
  if (typeof record !== 'object' || record === null) return undefined;
  if ('country' in record) {
    const { country } = record;
    if (
      typeof country === 'object' &&
      country !== null &&
      'iso_code' in country
    )
      return typeof country.iso_code === 'string'
        ? country.iso_code
        : undefined;
  }
  return 'country_code' in record && typeof record.country_code === 'string'
    ? record.country_code
    : undefined;
}
