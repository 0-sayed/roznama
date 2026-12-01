import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const denied = /\b(?:GPL|AGPL)-3\.0\b/;

/** @param {unknown} report */
export function findDeniedLicenses(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    throw new Error('Invalid pnpm license report');
  }
  return Object.entries(report).flatMap(([license, packages]) => {
    if (
      !Array.isArray(packages) ||
      packages.some((item) => typeof item?.name !== 'string')
    ) {
      throw new Error('Invalid pnpm license report');
    }
    return denied.test(license)
      ? [license + ': ' + packages.map(({ name }) => name).join(', ')]
      : [];
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const failures = findDeniedLicenses(JSON.parse(readFileSync(0, 'utf8')));
    if (failures.length) {
      console.error(failures.join('\n'));
      process.exitCode = 1;
    } else {
      console.log('Dependency license policy passed.');
    }
  } catch {
    console.error('Invalid pnpm license report');
    process.exitCode = 1;
  }
}
