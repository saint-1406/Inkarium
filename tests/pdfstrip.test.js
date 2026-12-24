import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { pageRuns, removeOldText, scanTextOps } from '../src/reader/pdfstrip.js';

const open = (bytes) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
const close = (doc) => doc.loadingTask.destroy();

const textOf = async (bytes, n = 1) => {
  const doc = await open(bytes);
  const content = await (await doc.getPage(n)).getTextContent();
  await close(doc);
  return content.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
};

/** Every stream of the file, unpacked: what someone digging in the file would find. */
const rawText = async (bytes) => {
  const pdf = await PDFDocument.load(bytes);
  let out = '';
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    try {
      out += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1');
    } catch {
      // not a text stream
    }
  }
  return out;
};

/** The edit a person would make of the line holding `words`, as the reader records it (pdf.js lineAt). */
async function editOf(bytes, words, { page = 1, original = null, text = 'new words', id = 'e-test0001' } = {}) {
  const doc = await open(bytes);
  const source = await doc.getPage(page);
  const viewport = source.getViewport({ scale: 1 });
  const { items } = await source.getTextContent();
  const item = items.find((i) => i.str.includes(words));
  assert.ok(item, `the page has "${words}"`);
  const [a, b, c, d, x, y] = item.transform;
  const along = Math.hypot(a, b) || 1;
  const size = item.height || Math.hypot(c, d);
  const [x0, y0] = viewport.convertToViewportPoint(x, y);
  const [x1] = viewport.convertToViewportPoint(x + (a / along) * item.width, y + (b / along) * item.width);
  await close(doc);
  const vw = viewport.width;
  const vh = viewport.height;
  return { id, page, x: x0 / vw, w: (x1 - x0) / vw, y: (y0 - size) / vh, h: (size * 1.3) / vh, base: y0 / vh, size: size / vw, original: original ?? item.str, text };
}

async function strip(bytes, edits) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const shown = await open(bytes);
  const done = await removeOldText({ pdf, shown, edits, OPS, reopen: open, close });
  await close(shown);
  return { done, bytes: await pdf.save() };
}

async function make(draw, { rotate = 0 } = {}) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const page = pdf.addPage([400, 300]);
  if (rotate) page.setRotation(degrees(rotate));
  await draw(page, pdf, await pdf.embedFont(StandardFonts.Helvetica));
  return pdf.save();
}

test('the old line goes from the file, the other lines stay where they were', async () => {
  const bytes = await make((page, pdf, font) => {
    page.drawText('Secret salary 5000', { x: 30, y: 250, size: 14, font });
    page.drawText('Second line', { x: 30, y: 220, size: 14, font });
  });
  const out = await strip(bytes, [await editOf(bytes, 'Secret salary')]);
  assert.deepEqual([...out.done], ['e-test0001']);
  assert.equal(await textOf(out.bytes), 'Second line');
  const hex = Buffer.from('Secret salary').toString('hex').toUpperCase();
  assert.ok((await rawText(bytes)).includes(hex), 'the check can see the words in the file before');
  assert.ok(!(await rawText(out.bytes)).includes(hex), 'not left in an unused stream either');
});

test('an embedded font with two-byte codes, Cyrillic', async () => {
  const noto = readFileSync(new URL('../node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf', import.meta.url));
  const bytes = await make(async (page, pdf) => {
    const font = await pdf.embedFont(noto, { subset: false });
    page.drawText('Старая строка текста', { x: 30, y: 250, size: 14, font });
    page.drawText('Вторая остаётся', { x: 30, y: 220, size: 14, font });
  });
  const out = await strip(bytes, [await editOf(bytes, 'Старая')]);
  assert.equal(out.done.size, 1);
  assert.equal(await textOf(out.bytes), 'Вторая остаётся');
});

test('two columns on one baseline: only the edited one goes', async () => {
  const bytes = await make((page, pdf, font) => {
    page.drawText('Left column', { x: 30, y: 250, size: 12, font });
    page.drawText('Right column', { x: 250, y: 250, size: 12, font });
  });
  const out = await strip(bytes, [await editOf(bytes, 'Left column')]);
  assert.equal(out.done.size, 1);
  assert.equal(await textOf(out.bytes), 'Right column');
});

test('text that follows on in the same text object does not move', async () => {
  const bytes = await make(async (page, pdf, font) => {
    page.drawText('x', { x: 1, y: 1, size: 1, font });
    const name = page.node.newFontDictionary('F9', font.ref);
    const hex = (s) => `<${Buffer.from(s).toString('hex')}>`;
    const stream = pdf.context.flateStream(`BT ${name} 12 Tf 15 TL 30 250 Td ${hex('AAAA ')} Tj [${hex('BB')} -120 ${hex('BB')}] TJ 0 -30 Td ${hex('CCCC')} Tj ${hex('DDDD')} ' ET`);
    page.node.set(PDFName.of('Contents'), pdf.context.register(stream));
  });
  const doc = await open(bytes);
  const before = (await pageRuns(await doc.getPage(1), OPS)).runs;
  await close(doc);
  const edit = await editOf(bytes, 'CCCC');
  const out = await strip(bytes, [edit]);
  assert.equal(out.done.size, 1);
  const after = await open(out.bytes);
  const now = (await pageRuns(await after.getPage(1), OPS)).runs;
  await close(after);
  const places = (runs) => runs.flatMap((r) => r.glyphs.map((g) => `${g.text}:${g.x.toFixed(1)},${g.y.toFixed(1)}`));
  assert.deepEqual(places(now), places(before).filter((p) => !p.startsWith('C:')));
});

test('a turned page', async () => {
  const bytes = await make(
    (page, pdf, font) => {
      page.drawText('Turned line', { x: 200, y: 40, size: 14, font, rotate: degrees(90) });
      page.drawText('Another one', { x: 240, y: 40, size: 14, font, rotate: degrees(90) });
    },
    { rotate: 90 },
  );
  const out = await strip(bytes, [await editOf(bytes, 'Turned line')]);
  assert.equal(out.done.size, 1);
  assert.equal(await textOf(out.bytes), 'Another one');
});

test('words that are not the whole operator stay: nothing else may go with them', async () => {
  const bytes = await make((page, pdf, font) => page.drawText('Total: 100 and more text', { x: 30, y: 250, size: 14, font }));
  const edit = await editOf(bytes, 'Total', { original: 'Total: 100' });
  edit.w *= 0.4;
  const out = await strip(bytes, [edit]);
  assert.equal(out.done.size, 0);
  assert.equal(await textOf(out.bytes), 'Total: 100 and more text');
});

test('the words on the page are not the words that were edited: left alone', async () => {
  const bytes = await make((page, pdf, font) => page.drawText('Actual words', { x: 30, y: 250, size: 14, font }));
  const out = await strip(bytes, [await editOf(bytes, 'Actual', { original: 'Different words' })]);
  assert.equal(out.done.size, 0);
  assert.equal(await textOf(out.bytes), 'Actual words');
});

test('the scanner skips strings, comments and inline pictures', () => {
  const stream = 'BT (a \\) Tj) Tj % (b) Tj\n[<0041> 5 (c)] TJ ET BI /W 1 /H 1 ID \x00Tj\x01 EI BT (d) \' ET';
  const ops = scanTextOps(Uint8Array.from(stream, (c) => c.charCodeAt(0)));
  assert.deepEqual(ops.map((o) => o.op), ['Tj', 'TJ', "'"]);
  assert.deepEqual(ops.map((o) => o.bytes), [6, 3, 1]);
});
