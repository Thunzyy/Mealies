import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { findPhoto, photoAliases, normalizePhotoName } from '../shared/catalogue-contract/photoCatalogue';
import { normalizeToolName } from '../shared/catalogue-contract/contract';

// Decode the RGBA8 PNG scanlines so an opaque PNG cannot pass as a cutout.
function alphaPixels(png: Buffer): number[] {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.equal(png[24], 8);
  assert.equal(png[25], 6);
  assert.equal(png[28], 0, 'non-interlaced thumbnails');
  const chunks: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const decoded = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= 4 ? decoded[at - 4] : 0;
      const up = y > 0 ? decoded[at - stride] : 0;
      const diagonal = y > 0 && x >= 4 ? decoded[at - stride - 4] : 0;
      const p = left + up - diagonal;
      const dl = Math.abs(p - left), du = Math.abs(p - up), dd = Math.abs(p - diagonal);
      const paeth = dl <= du && dl <= dd ? left : du <= dd ? up : diagonal;
      assert.ok(filter <= 4);
      const predictor = [0, left, up, Math.floor((left + up) / 2), paeth][filter];
      decoded[at] = (raw[y * (stride + 1) + x + 1] + predictor) & 255;
    }
  }
  return Array.from({ length: width * height }, (_, i) => decoded[i * 4 + 3]);
}

test('catalogue matches curated French and English names despite casing, accents or curly apostrophes', () => {
  assert.equal(findPhoto('food', '  HUILE D’OLIVE '), 'oil');
  assert.equal(findPhoto('food', 'Chicken breast'), 'chicken');
  assert.equal(findPhoto('food', 'quinoa cru'), 'quinoa');
  assert.equal(findPhoto('tool', 'POÊLE À FRIRE'), 'pan');
  assert.equal(findPhoto('tool', 'planche à découper'), 'board');
  assert.equal(findPhoto('tool', '  E\u0301PLUCHE‑LEGUMES  '), 'peeler');
  assert.equal(findPhoto('tool', ' Epluche    legumes '), 'peeler');
});

test('unknown, prepared or composite ingredients never borrow an unrelated photo', () => {
  for (const name of [undefined, '', 'bouillon de poulet', 'jus de citron', 'jus de citron vert', 'huile de noix', 'poulet et riz', 'quinoa rouge', '2 citrons']) {
    assert.equal(findPhoto('food', name), undefined, String(name));
  }
  assert.equal(findPhoto('tool', 'planche électrique inconnue'), undefined);
  assert.equal(findPhoto('food', 'poêle'), undefined);
  assert.equal(findPhoto('tool', 'poulet'), undefined);
});

test('every alias has a local RGBA PNG, documented source and licence, with no orphan credits', () => {
  const root = new URL('../assets/catalogue/', import.meta.url);
  const credits: { id: string; file: string; source: string; licenseUrl: string; origin: string; generationBrief?: string }[] = JSON.parse(readFileSync(new URL('credits.json', root), 'utf8'));
  const ids = [...Object.keys(photoAliases.food), ...Object.keys(photoAliases.tool)];
  assert.deepEqual(credits.map(entry => entry.id).sort(), ids.sort());
  for (const entry of credits) {
    assert.equal(entry.file, `${entry.id}.png`);
    const file = new URL(entry.file, root);
    assert.ok(existsSync(file));
    const bytes = readFileSync(file);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes[25], 6, `${entry.id}: must retain RGBA alpha`);
    const alpha = alphaPixels(bytes);
    assert.ok(alpha.filter(value => value === 0).length > alpha.length * 0.1, `${entry.id}: transparent background missing`);
    assert.ok(alpha.some(value => value > 200), `${entry.id}: subject missing`);
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    const edges = alpha.filter((_, i) => i < width || i >= width * (height - 1) || i % width === 0 || i % width === width - 1);
    assert.ok(edges.every(value => value <= 32), `${entry.id}: subject reaches image boundary`);
    assert.ok(readFileSync(file).length < 150_000, `${entry.id}: thumbnail exceeds size budget`);
    if (entry.origin === 'generated') {
      assert.ok(entry.generationBrief);
      assert.equal(entry.source, '');
      assert.equal(entry.licenseUrl, '');
    } else {
      assert.equal(entry.origin, 'photograph');
      assert.match(entry.source, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      assert.match(entry.licenseUrl, /^https:\/\/creativecommons\.org\//);
    }
  }
});

test('every curated alias resolves without collisions and both inventories cover everyday cooking', () => {
  assert.ok(Object.keys(photoAliases.food).length >= 60);
  assert.ok(Object.keys(photoAliases.tool).length >= 25);
  for (const kind of ['food', 'tool'] as const) {
    const names = new Map<string, string>();
    for (const [id, aliases] of Object.entries(photoAliases[kind])) {
      for (const alias of aliases) {
        const name = kind === 'tool' ? normalizeToolName(alias) : normalizePhotoName(alias);
        assert.ok(!names.has(name) || names.get(name) === id, `ambiguous ${alias}`);
        names.set(name, id);
        assert.equal(findPhoto(kind, alias), id);
      }
    }
  }
  assert.equal(findPhoto('food', 'citron vert'), 'lime');
  assert.equal(findPhoto('tool', 'Cuiseur vapeur'), 'steamer');
  assert.equal(findPhoto('tool', 'Couteau'), 'knife');
});


test('validated French, English and German ingredient names share an image', () => {
  for (const name of ['farine', 'flour', 'plain flour', 'Mehl', 'Weizenmehl']) {
    assert.equal(findPhoto('food', name), 'flour');
  }
  for (const name of ['oeuf', 'large eggs', 'Eier']) assert.equal(findPhoto('food', name), 'egg');
  for (const name of ['lait', 'milk', 'Milch']) assert.equal(findPhoto('food', name), 'milk');
  for (const name of ['sucre', 'caster sugar', 'Zucker']) assert.equal(findPhoto('food', name), 'sugar');
  assert.equal(findPhoto('food', 'almond flour'), undefined);
  assert.equal(findPhoto('food', 'Mandelmehl'), undefined);
});
