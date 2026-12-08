import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sharp = createRequire(import.meta.url)('sharp');
const root = process.argv[2] ?? fileURLToPath(new URL('../public/brand/', import.meta.url));
const lettering = process.argv[3] ?? fileURLToPath(new URL('../design/brand/frondose-lettering.svg', import.meta.url));
const file = name => join(root, name);
const original = await readFile(file('frondose-frond.png'));
const outline = /<path d="([MLCQZ\d. -]+)"\s*\/>/.exec(await readFile(lettering, 'utf8'))?.[1];
if (!outline) throw new Error('Expected the reviewed Frondose lettering outline.');

// Preserve the approved flower. Crop only its transparent margins for the
// lockup, then embed a compact raster so the SVG is usable offline.
const cropped = await sharp(original).trim({ background: '#00000000', threshold: 10 }).png().toBuffer();
const flower = await sharp(cropped).resize(336, 336, { fit: 'inside' }).png({ palette: true, quality: 96 }).toBuffer();
const href = 'data:image/png;base64,' + flower.toString('base64');
const flowerAt = (x, y, size) => '<image x="' + x + '" y="' + y + '" width="' + size + '" height="' + size + '" href="' + href + '"/>';
const svg = (w, h, body) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Frondose">' + body + '</svg>\n';
const outlineAt = color => '<path transform="translate(119 27.645)" fill="' + color + '" d="' + outline + '"/>';
const render = (markup, width) => sharp(Buffer.from(markup), { density: 288 }).resize({ width }).png();

await writeFile(file('frondose-symbol.svg'), svg(128, 128, flowerAt(11, 11, 106)));
await sharp(original).resize(512, 512).png().toFile(file('frondose-symbol.png'));
await sharp(original).resize(160, 160).webp({ lossless: true }).toFile(file('frondose-symbol.webp'));
await copyFile(file('frondose-frond-icon.png'), file('frondose-app-icon.png'));
for (const [mode, color] of [['dark', '#f7f8f8'], ['light', '#18191b']]) {
  const markup = svg(468, 112, flowerAt(15, 15, 82) + outlineAt(color));
  await writeFile(file('frondose-wordmark-' + mode + '.svg'), markup);
  await render(markup, 1404).toFile(file('frondose-wordmark-' + mode + '.png'));
}

// Bookmarks and cached clients still resolve, with today's flower, not the F.
for (const legacy of ['talvori', 'rumbo']) {
  for (const suffix of ['symbol.png', 'app-icon.png', 'wordmark-dark.png']) {
    await copyFile(file('frondose-' + suffix), file(legacy + '-' + suffix));
  }
}
for (const suffix of ['symbol.webp', 'wordmark-dark.svg', 'wordmark-light.svg', 'wordmark-light.png']) {
  await copyFile(file('frondose-' + suffix), file('talvori-' + suffix));
}
console.log('Generated approved-flower artwork and compatibility aliases in ' + root);
