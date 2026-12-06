import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Blob, Buffer as ShapingBuffer, Face, Font, shape } from 'harfbuzzjs';
import sharp from 'sharp';

const directory = new URL('../public/icons/', import.meta.url);
const rootFavicon = new URL('../public/favicon.ico', import.meta.url);
const brandDirectory = new URL('../public/brand/', import.meta.url);
const tile = '#101C18';
const ink = '#E4EEE9';
const accent = '#4CB383';
const faviconSizes = [16, 32, 48];

// Aref Ruqaa Bold: https://github.com/aliftype/aref-ruqaa (SIL OFL 1.1).
// The source is a version-pinned Fontsource subset.
const arabicSource = import.meta
  .resolve('@fontsource/aref-ruqaa/files/aref-ruqaa-arabic-700-normal.woff');

/** @param {Buffer} woff */
function unpackWoff(woff) {
  // HarfBuzz takes OpenType tables. Unwrap the WOFF 1 container so GSUB and
  // GPOS are both available when shaping and positioning the Arabic glyphs.
  const tableCount = woff.readUInt16BE(12);
  const sfnt = Buffer.alloc(woff.readUInt32BE(16));
  const searchPower = Math.floor(Math.log2(tableCount));
  const searchRange = 16 * 2 ** searchPower;
  woff.copy(sfnt, 0, 4, 8);
  sfnt.writeUInt16BE(tableCount, 4);
  sfnt.writeUInt16BE(searchRange, 6);
  sfnt.writeUInt16BE(searchPower, 8);
  sfnt.writeUInt16BE(tableCount * 16 - searchRange, 10);

  let offset = 12 + tableCount * 16;
  for (let index = 0; index < tableCount; index++) {
    const entry = 44 + index * 20;
    const record = 12 + index * 16;
    const start = woff.readUInt32BE(entry + 4);
    const compressedLength = woff.readUInt32BE(entry + 8);
    const length = woff.readUInt32BE(entry + 12);
    const bytes = woff.subarray(start, start + compressedLength);
    const table = compressedLength === length ? bytes : inflateSync(bytes);
    woff.copy(sfnt, record, entry, entry + 4);
    woff.copy(sfnt, record + 4, entry + 16, entry + 20);
    sfnt.writeUInt32BE(offset, record + 8);
    sfnt.writeUInt32BE(length, record + 12);
    table.copy(sfnt, offset);
    offset += Math.ceil(length / 4) * 4;
  }
  return sfnt;
}

/** @param {Font} font @param {string} text @param {number} tracking */
function outline(font, text, tracking = 0) {
  const buffer = new ShapingBuffer();
  buffer.addText(text);
  buffer.guessSegmentProperties();
  shape(font, buffer);

  let pen = 0;
  let left = Infinity;
  let bottom = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  const paths = buffer.getGlyphInfosAndPositions().map((glyph) => {
    const { codepoint, xOffset = 0, yOffset = 0, xAdvance = 0 } = glyph;
    const box = font.glyphExtents(codepoint);
    if (!codepoint || !box) throw new Error(`Missing outline for ${text}`);
    const x = pen + xOffset;
    const y = yOffset;
    pen += xAdvance + tracking;
    left = Math.min(left, x + box.xBearing);
    right = Math.max(right, x + box.xBearing + box.width);
    top = Math.max(top, y + box.yBearing);
    bottom = Math.min(bottom, y + box.yBearing + box.height);
    return `<path transform="translate(${x} ${y})" d="${font.glyphToPath(codepoint)}"/>`;
  });
  return { paths, left, right, top, bottom };
}

/**
 * @param {ReturnType<typeof outline>} run
 * @param {{ x: number, y: number, width: number, height: number }} box
 */
function place(run, box) {
  const scale = Math.min(
    box.width / (run.right - run.left),
    box.height / (run.top - run.bottom),
  );
  const x = box.x - ((run.left + run.right) / 2) * scale;
  const y = box.y + ((run.top + run.bottom) / 2) * scale;
  return placeRun(run, x, y, scale);
}

/**
 * @param {ReturnType<typeof outline>} run
 * @param {number} x
 * @param {number} y
 * @param {number} scale
 */
function placeRun(run, x, y, scale) {
  return `<g transform="translate(${x.toFixed(4)} ${y.toFixed(4)}) scale(${scale.toFixed(6)} ${(-scale).toFixed(6)})">${run.paths.join('')}</g>`;
}

/** @param {Buffer[]} frames */
function faviconIco(frames) {
  const header = Buffer.alloc(6 + 16 * frames.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  for (const [index, png] of frames.entries()) {
    const entry = 6 + 16 * index;
    header[entry] = faviconSizes[index];
    header[entry + 1] = faviconSizes[index];
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  }
  return Buffer.concat([header, ...frames]);
}

/** @param {Buffer} svg @param {Buffer} smallFavicon */
async function generateAppIcons(svg, smallFavicon) {
  // Apple and maskable icons fill the square so the OS can apply its own mask.
  const squareSvg = Buffer.from(
    svg
      .toString()
      .replace(/(<rect id="icon-background"[^>]*?) rx="[^"]+"/u, '$1'),
  );

  /** @param {number} size */
  function render(size, opaque = false) {
    const icon = sharp(opaque ? squareSvg : svg).resize(size, size);
    if (opaque) icon.flatten({ background: tile });
    return icon.png().toBuffer();
  }

  const [regular192, regular512, maskable, apple, favicon] = await Promise.all([
    render(192),
    render(512),
    render(512, true),
    render(180, true),
    Promise.all(
      faviconSizes.map((size) =>
        sharp(size === 16 ? smallFavicon : svg)
          .resize(size, size)
          .png()
          .toBuffer(),
      ),
    ),
  ]);

  return {
    'roznama-192.png': regular192,
    'roznama-512.png': regular512,
    'roznama-maskable-512.png': maskable,
    'apple-touch-icon.png': apple,
    'favicon.ico': faviconIco(favicon),
  };
}

export async function generateBrand() {
  const arabicBytes = await readFile(new URL(arabicSource));
  const arabic = new Font(new Face(new Blob(unpackWoff(arabicBytes))));
  const nameRun = outline(arabic, 'روزنامة');
  const subtitleRun = outline(arabic, 'الأنظمة السعودية');
  const name = place(nameRun, {
    x: 180,
    y: 58,
    width: 330,
    height: 112,
  });
  const subtitle = place(subtitleRun, {
    x: 180,
    y: 151,
    width: 342,
    height: 72,
  });
  const horizontalWidth = 432;
  const baseline = 71;
  const gap = 16;
  const subtitleScale = 0.041;
  const nameScale = 0.074;
  const subtitleWidth = (subtitleRun.right - subtitleRun.left) * subtitleScale;
  const nameWidth = (nameRun.right - nameRun.left) * nameScale;
  const left = (horizontalWidth - subtitleWidth - gap - nameWidth) / 2;
  const subtitleX = left - subtitleRun.left * subtitleScale;
  const nameX = left + subtitleWidth + gap - nameRun.left * nameScale;
  const horizontal =
    placeRun(nameRun, nameX, baseline, nameScale) +
    placeRun(subtitleRun, subtitleX, baseline, subtitleScale);

  /**
   * @param {string} fill
   * @param {string} artwork
   * @param {number} width
   * @param {number} height
   */
  function wordmark(
    fill,
    artwork = name + subtitle,
    width = 360,
    height = 192,
  ) {
    return Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="روزنامة الأنظمة السعودية"><g id="wordmark" fill="${fill}">${artwork}</g></svg>\n`,
    );
  }

  const standard = wordmark(ink);
  const green = wordmark(accent);
  const horizontalInk = wordmark(ink, horizontal, horizontalWidth, 96);
  const horizontalAccent = wordmark(accent, horizontal, horizontalWidth, 96);
  const [standardPng, greenPng, horizontalPng] = await Promise.all([
    sharp(standard).png().toBuffer(),
    sharp(green).png().toBuffer(),
    sharp(horizontalInk).png().toBuffer(),
  ]);

  const glyph = outline(arabic, 'ر');
  const initial = place(glyph, {
    x: 61,
    y: 64,
    width: 72,
    height: 65,
  });
  const dot = '<circle cx="93" cy="88" r="6"';
  /** @param {string} glyphMarkup */
  const iconArtwork = (glyphMarkup) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 128 128"><rect id="icon-background" width="128" height="128" rx="28" fill="${tile}"/><g fill="${accent}">${glyphMarkup}</g>${dot} fill="${accent}"/></svg>\n`,
    );
  const iconSvg = iconArtwork(initial);
  const smallFavicon = iconArtwork(
    place(glyph, { x: 59, y: 63, width: 84, height: 76 }),
  );
  const monochrome = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><g fill="currentColor">${initial}${dot}/></g></svg>\n`,
  );
  return {
    icons: {
      ...(await generateAppIcons(iconSvg, smallFavicon)),
      'roznama.svg': iconSvg,
      'favicon.svg': iconSvg,
      'roznama-monochrome.svg': monochrome,
    },
    wordmarks: {
      'roznama-wordmark.svg': standard,
      'roznama-wordmark-accent.svg': green,
      'roznama-wordmark-mono.svg': wordmark('currentColor'),
      'roznama-wordmark@2x.png': standardPng,
      'roznama-wordmark-accent@2x.png': greenPng,
      'roznama-wordmark-horizontal.svg': horizontalInk,
      'roznama-wordmark-horizontal-accent.svg': horizontalAccent,
      'roznama-wordmark-horizontal@2x.png': horizontalPng,
    },
  };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const { icons, wordmarks } = await generateBrand();
  for (const [filename, data] of Object.entries(icons)) {
    await writeFile(new URL(filename, directory), data);
  }
  await writeFile(rootFavicon, icons['favicon.ico']);
  await mkdir(brandDirectory, { recursive: true });
  for (const [filename, data] of Object.entries(wordmarks)) {
    await writeFile(new URL(filename, brandDirectory), data);
  }
}
