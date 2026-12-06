import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { generateBrand } from '../../scripts/generate-app-icons.mjs';
import manifest from '../../src/app/manifest';

const directory = new URL('../../public/icons/', import.meta.url);
const readIcon = (filename: string) => readFile(new URL(filename, directory));
const pngSizes = {
  'roznama-192.png': 192,
  'roznama-512.png': 512,
  'roznama-maskable-512.png': 512,
  'apple-touch-icon.png': 180,
};

it('uses the client page background and declares separate icon purposes', () => {
  expect(manifest()).toMatchObject({
    theme_color: '#0A1411',
    background_color: '#0A1411',
    icons: [
      { src: '/icons/roznama-192.png?v=t011', purpose: 'any' },
      { src: '/icons/roznama-512.png?v=t011', purpose: 'any' },
      { src: '/icons/roznama-maskable-512.png?v=t011', purpose: 'maskable' },
      { src: '/icons/roznama-monochrome.svg?v=t011', purpose: 'monochrome' },
    ],
  });
});

it('ships the expected raster sizes and an opaque Apple touch icon', async () => {
  const assets = await Promise.all(
    Object.entries(pngSizes).map(async ([filename, size]) => ({
      filename,
      size,
      bytes: await readIcon(filename),
    })),
  );
  for (const { filename, size, bytes } of assets) {
    expect(await sharp(bytes).metadata()).toMatchObject({
      format: 'png',
      width: size,
      height: size,
      hasAlpha: !['apple-touch-icon.png', 'roznama-maskable-512.png'].includes(
        filename,
      ),
    });
  }
});

it('ships the same 16, 32, and 48 pixel favicon at both paths', async () => {
  const ico = await readIcon('favicon.ico');
  expect(ico.readUInt16LE(2)).toBe(1);
  const sizes = [16, 32, 48];
  expect(ico.readUInt16LE(4)).toBe(sizes.length);
  let offset = 6 + 16 * sizes.length;
  for (const [index, size] of sizes.entries()) {
    const entry = 6 + 16 * index;
    expect([...ico.subarray(entry, entry + 2)]).toEqual([size, size]);
    expect(ico.readUInt32LE(entry + 12)).toBe(offset);
    const end = offset + ico.readUInt32LE(entry + 8);
    expect(await sharp(ico.subarray(offset, end)).metadata()).toMatchObject({
      format: 'png',
      width: size,
      height: size,
    });
    offset = end;
  }
  expect(offset).toBe(ico.length);
  expect(await readFile(new URL('../favicon.ico', directory))).toEqual(ico);
});

it('keeps every pixel of the maskable motif within the central safe circle', async () => {
  const png = await readIcon('roznama-maskable-512.png');
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const center = info.width / 2;
  let motifPixels = 0;
  let outsidePixels = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const pixel = (y * info.width + x) * info.channels;
      if (
        data[pixel] === 0x10 &&
        data[pixel + 1] === 0x1c &&
        data[pixel + 2] === 0x18
      )
        continue;
      motifPixels++;
      if (Math.hypot(x + 0.5 - center, y + 0.5 - center) > info.width * 0.4)
        outsidePixels++;
    }
  }
  expect(motifPixels).toBeGreaterThan(0);
  expect(outsidePixels).toBe(0);
});

it('regenerates the checked-in logo and icon assets byte for byte', async () => {
  const { icons, wordmarks } = await generateBrand();
  expect(Object.keys(icons).sort()).toEqual(
    [
      ...Object.keys(pngSizes),
      'favicon.ico',
      'roznama.svg',
      'favicon.svg',
      'roznama-monochrome.svg',
    ].sort(),
  );
  for (const [filename, bytes] of Object.entries(icons)) {
    expect((await readIcon(filename)).equals(bytes), filename).toBe(true);
  }
  expect(Object.keys(wordmarks).sort()).toEqual([
    'roznama-wordmark-accent.svg',
    'roznama-wordmark-accent@2x.png',
    'roznama-wordmark-horizontal-accent.svg',
    'roznama-wordmark-horizontal.svg',
    'roznama-wordmark-horizontal@2x.png',
    'roznama-wordmark-mono.svg',
    'roznama-wordmark.svg',
    'roznama-wordmark@2x.png',
  ]);
  for (const [filename, asset] of Object.entries(wordmarks)) {
    const checkedIn = await readFile(
      new URL(`../../public/brand/${filename}`, import.meta.url),
    );
    expect(checkedIn.equals(asset), filename).toBe(true);
    if (filename.endsWith('.png')) {
      expect(await sharp(asset).metadata()).toMatchObject({
        ...(filename.includes('horizontal')
          ? { width: 432, height: 96 }
          : { width: 360, height: 192 }),
        hasAlpha: true,
      });
    } else {
      const svg = asset.toString();
      expect(svg).toContain('role="img" aria-label="روزنامة الأنظمة السعودية"');
      expect(svg).toContain('<path');
      expect(svg).not.toMatch(/<text\b|font-family/u);
    }
  }
});

it('renders at least 12 pixels of subtitle ink at the smallest app header width', async () => {
  const { wordmarks } = await generateBrand();
  const { data, info } = await sharp(wordmarks['roznama-wordmark.svg'])
    .resize({ width: 96 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rows: number[] = [];
  for (let y = Math.ceil((info.height * 118) / 192); y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data.readUInt8((y * info.width + x) * info.channels + 3) >= 128) {
        rows.push(y);
        break;
      }
    }
  }
  expect(rows.length).toBeGreaterThanOrEqual(12);
});
